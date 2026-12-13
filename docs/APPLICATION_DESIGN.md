# 「資料みて！」アプリケーション設計

## 1. 文書情報

- 状態: Easy Auth移行実装中
- 対象: 初期リリース
- 最終更新日: 2026-10-04
- 実装状態: 初期リリース分を実装済み(実装中の判断は`docs/agent/QUESTIONS.md`の回答を反映)

この文書は、`docs/ラフ仕様.md`と要件ヒアリングの結果をもとに、初期リリースの
機能、データ、セキュリティ、運用の設計を定義する。

## 2. 目的

Entra IDで許可された社内ユーザーが、閲覧用HTML資料をアップロードし、固定URLを
使って安全に共有できるようにする。

アップロードされたHTMLは信頼しない。アプリ本体とは別のオリジンで表示し、
実行可能な機能と外部リソースの自動読み込みを無効化する。

## 3. 対象範囲

### 3.1 初期リリースに含める機能

- 単一の`.html`または`.htm`ファイルのアップロード
- ドラッグ＆ドロップとファイル選択
- 1回につき1ファイルのアップロード
- 形式・リンク検査、無効化対象機能の警告
- 資料ごとの推測困難な固定URL
- ログイン済み利用者間でのURL共有
- 所有者別の資料一覧
- 静止画によるリンクプレビュー
- 資料URLのコピー
- 所有者による削除
- 管理者による全資料の検索、閲覧、強制削除
- 管理者による監査履歴の検索、閲覧
- アップロード、閲覧、削除の監査

### 3.2 初期リリースに含めない機能

- ZIPファイルと複数アセットのアップロード
- 複数ファイルの一括アップロード
- アップロードHTMLのダウンロード
- 資料の差し替え、版管理
- オーナー変更
- 一般ユーザー向けの検索、絞り込み
- ごみ箱、利用者による復元
- 監査履歴のCSV出力
- アプリ独自のメール通知
- スマートフォン、タブレット対応
- 管理画面からの環境設定変更
- プレビュー生成失敗後の管理者による手動再実行
- Teams Link Unfurlingによる資料固有のAdaptive Card・スクリーンショット表示
- Teamsなどのcrawler向けに認証不要で資料情報を返すOGP・preview endpoint

## 4. 利用者と権限

### 4.1 Entra ID App Roles

Entra IDのエンタープライズアプリで「割り当てが必要」を有効にし、次の2種類の
App Roleを定義する。

- `User`
- `Admin`

既存のEntra IDセキュリティグループをエンタープライズアプリ上で各App Roleへ
割り当てる。Easy Authから渡される`roles` claimをアプリが検証する。`Admin`は一般機能と
管理機能の両方を利用でき、`User`との二重割り当てを必要としない。グループをrole claim
として発行せず、App Roleと所属グループを混在させない。

所属(`groups` claim)は**任意の利用者属性**とする。発行する環境では、同じアプリ登録で
`groups` claimを発行し、利用者の所属コードを複数値で受け取る。発行する場合の構成は
「アプリケーションに割り当てられたグループ」だけを対象とする。オンプレAD同期グループは
所属コードと一致する`sAMAccountName`、クラウド専用グループを使用する場合は`displayName`を
発行する。クラウド専用グループ名の発行は、アプリへ明示的に割り当てたグループだけに限定する。
`groups`を発行しない環境(staging)では、アプリ登録に所属グループの設定を入れない。

`roles`は操作認可、`groups`は所属表示と監査時点情報に使う。特定の所属コードを
`User`・`Admin`権限へ直接対応付けない。アプリはtokenに載っていた所属だけを保持して
監査履歴へ記録し、`groups`が空・欠落・overageの場合も利用を拒否しない(その操作の
監査履歴では所属が空になる)。利用可否はApp Roleだけで決める。通常要求ごとに
Microsoft Graphは呼ばず、Token Storeも有効にしない。

所属を必須にしない理由: 所属は認可に使わず、表示と監査時点の記録だけに使う属性である。
必須にすると、グループをアプリへ割り当てるためのEntra ID P1以上のライセンスと、overage・
グループ名変更に起因するログイン失敗の運用が必要になるため、任意とした(2026-11-14決定)。
所属を発行しない環境では、操作時点の所属を監査履歴から追跡できない。

テナントはEasy Auth設定とアプリの`tid`検証の両方で固定し、利用者の内部識別子には
`oid`を使う。メールアドレスと表示名は画面表示と監査時点の確認だけに使い、利用者識別や
認可判定には使わない。認証フローと本番セッションCookieはEasy Authが管理し、アプリは
独自のMSAL、client secret、callback route、署名付き本番セッションを持たない。

### 4.2 権限表

| 操作 | 一般ユーザー | オーナー | 管理者 |
|---|---:|---:|---:|
| HTMLのアップロード | 可 | 可 | 可 |
| URLを知っている資料の閲覧 | 可 | 可 | 可 |
| 自分の資料一覧の閲覧 | 可 | 可 | 可 |
| 自分の資料の削除 | - | 可 | 可 |
| 他人の資料一覧・検索 | 不可 | 不可 | 可 |
| 他人の資料の強制削除 | 不可 | 不可 | 可 |
| 監査履歴の検索・閲覧 | 不可 | 不可 | 可 |
| オーナー変更 | 不可 | 不可 | 不可 |

オーナー判定にはEntra IDの変更されにくい内部識別子を使う。メールアドレスは
画面表示と監査時点の利用者確認に使い、認可判定には使わない。

すべての認可はloader、action、表示サービス、データアクセス直前でサーバー側が
実施する。UIの非表示だけを認可に使用しない。

## 5. 画面設計

### 5.1 ログイン画面

- Entra IDログインへの導線を表示し、POST後に`/.auth/login/aad`へ遷移する。
- ログイン済みの場合は初期画面へ遷移する。ただしEasy Authの認証除外pathではログイン状態が
  アプリへ渡らないため、Azure上ではログイン済みでも未ログイン画面を表示する(§7.1.1)。
- ログアウトもアプリのPOST actionで同一オリジンを確認してから
  `/.auth/logout`へ遷移する。
- `/.auth/login/aad`と`/.auth/logout`はEasy Authのendpointで、アプリのrouteではない。
  ログインとログアウトは画面内の遷移にせず、document全体の遷移で行う。

### 5.2 初期画面

- アプリ名「資料みて！」を表示する。
- ログインユーザーの氏名とメールアドレスを表示する。
- HTMLのドロップ領域と「ファイルを選択」ボタンを表示する。
- 1回につき1ファイルだけ受け付ける。
- 自分がアップロードした資料だけを新しい順に表示する。
- 初回20件を表示し、「次を表示」で20件ずつ追加する。
- 一般ユーザー向けの検索・絞り込みは設けない。

カードには次を表示する。

- プレビュー画像。生成失敗時は共通の代替画像
- HTMLの`title`。取得できない場合は元ファイル名
- 元ファイル名
- アップロード日時
- ファイルサイズ
- プレビュー状態
- 資料を開く操作
- URLをコピーする操作
- オーナーだけに表示する削除操作

日時は日本時間で`YYYY/MM/DD HH:mm`形式とし、DBにはUTCで保存する。

### 5.3 アップロード結果

- 基本検査とリンク検査が完了したら、資料表示画面へ遷移する。
- JavaScriptや無効化対象の機能を検出した場合は、表示時に動作しないことを警告する。
- プレビュー画像はバックグラウンドで生成する。
- 生成中は共通の処理中画像、生成失敗時は共通の代替画像をカードへ表示する。

### 5.4 資料表示画面

- 固定URLは`/documents/{documentId}`形式とする。
- 未ログインの場合はEntra IDログイン後に同じURLへ戻す。
- 所有者以外も、URLを知っているログイン済みユーザーであれば閲覧できる。
- 上部に「URLをコピー」と「初期画面へ戻る」を表示する。
- 見出しに資料タイトルを表示する。タイトルが無い場合は元ファイル名、それも無い場合は
  「資料」と表示する。所有者以外の閲覧者にも同じ見出しを表示する。
- 表示grantの期限切れなどで表示できなかった場合に備え、「表示をやり直す」を表示する。
  押すとgrantを取り直して再表示する。
- Teamsなどへ共有するのはこのアプリ側固定URLとし、DisplayのURLやgrantは共有しない。
- 初期リリースではTeams上の資料固有プレビューを保証せず、URLまたは汎用的な
  アプリ情報だけが表示される前提とする。
- HTMLは別オリジンの制限付き`iframe`内へ表示する。
- アプリのJavaScriptを必須とし、無効時は資料本文を表示しない。
- アップロードHTMLのダウンロード操作は設けない。
- 閲覧成功を監査履歴へ記録する。

### 5.5 削除確認

- 資料タイトルを表示する。
- 削除後は利用者が復元できないことを表示する。
- 確認後にだけ削除actionを実行する。

### 5.6 管理画面

全資料を次の条件で検索できる。

- 資料ID
- オーナーのメールアドレス
- 元ファイル名
- アップロード日時

管理者は資料を閲覧し、強制削除できる。オーナー変更はできない。管理者による
閲覧と削除も監査履歴へ記録する。

検索条件の扱い:

- 資料IDは完全一致とする。
- オーナーのメールアドレスと元ファイル名は、大文字小文字を区別しない部分一致とする。
  入力中の`%`と`_`はワイルドカードとして扱わない。
- アップロード日時は日本時間の分単位で指定する。開始は指定した分を含み、終了は
  指定した分の終わりまでを含む。
- 1ページは20件とし、初期画面と同じkeyset paginationで追加読込する。
- 強制削除後は、利用者による削除と同じく初期画面へ戻す。
- 初期画面には、管理者にだけ管理画面と監査履歴画面へのリンクを表示する。これは
  表示制御であり、認可は各画面のloaderで改めて判定する。

### 5.7 監査履歴画面

管理者だけが、アップロード、閲覧、削除、管理操作の履歴を、日時、利用者、
資料ID、操作、結果で検索・閲覧できる。監査履歴の閲覧自体も監査対象とする。
CSV出力と詳細分析機能は設けない。

「利用者」は次の2つの欄で検索する。どちらも検索条件にだけ使い、認可判定には使わない。

- 利用者のメールアドレス: 操作時点のメールアドレスに対する、大文字小文字を区別しない
  部分一致
- 利用者ID: Entraの`oid`(`actor_subject_id`)に対する完全一致

日時の粒度、1ページの件数、paginationは管理画面(§5.6)と同じとする。

プレビュー生成の結果は`upload`として記録される(§12.2)。画面ではPreview Jobが記録した行
(`actor_roles`が`null`の`upload`)の操作を「プレビュー生成」、利用者を「(Preview Job)」と
表示し、利用者のアップロードと見分けられるようにする。利用者IDはアップロードした利用者の
ものを引き継いで表示する。操作での絞り込みの「アップロード」にはプレビュー生成も含まれる。

## 6. HTML受け入れ仕様

### 6.1 基本条件

- 拡張子は`.html`または`.htm`
- ファイルは空でない
- UTF-8として読み取れる
- HTML文書として解析できる
- 最大サイズは10MB
- 1ユーザーあたりの有効な資料は最大100件
- 1ユーザーあたりの有効なHTML合計は最大500MB
- システム全体の有効なHTML合計は最大50GBとし、40GBで管理者へ警告する
- プレビュー画像は1件あたり最大1MB
- 削除済み資料は件数・容量上限の計算から除外する
- 保存期限は設けない
- 1ユーザーあたり1分間に最大5回までアップロードできる
- 同じユーザーの同時アップロードは1件までとする
- 件数、容量、頻度、同時実行の判定はPostgreSQLを使い、Redisなどは追加しない
- 制限値は環境設定で変更可能とする

Content-Type、拡張子、ファイル名は信用せず、サーバー側で内容を検査する。
ファイル名と`title`は表示用文字列として長さを制限し、HTMLとして解釈しない。

上記に加え、次の場合も拒否する。

- ファイル名が255文字を超える(`file_name_too_long`)
- ファイル名に制御文字(双方向制御文字・ゼロ幅文字を含む)またはパス区切りを含む
  (`invalid_file_name`)。`title`の双方向制御文字・ゼロ幅文字は拒否せず、表示用文字列から取り除く
- 要素の入れ子が512段、または要素数が50万を超える(`excessive_complexity`)。
  HTML解析の計算量とメモリが増え続けることを防ぐため

### 6.2 動的機能の扱い

JavaScript、`iframe`、フォームなどを含むことだけを理由にアップロードを拒否しない。
ただし、表示時には次の機能を無効化する。

- `javascript:`リンクを含むすべてのJavaScript
- inline event handler
- fetch、XHR、WebSocket、Beacon
- 外部画像、外部CSS、外部font、外部media
- `iframe`、`frame`、`object`、`embed`
- フォーム送信
- JavaScriptによるポップアップ
- ダウンロード
- Local Storage、Cookieなどの状態保存

無効化によって資料の一部または全部が表示されない可能性がある。アップロード時に
検出できた項目は警告として利用者へ示す。

表示に必要なCSSはHTML内へ、画像とfontはData URLへ含める自己完結HTMLを前提とする。
HTML属性で検出できる外部画像、stylesheet、font、media、`iframe`などの外部resource
参照は拒否する。inline CSS内など検査をすり抜けた外部resourceはCSPで遮断し、
プレビューと実表示の双方で読み込まない。

外部resourceの判定はfail closedとする。resourceを読み込む属性の値は、`data:`、
同一文書内(`#id`)、値なし、`about:blank`だけを許可する。`<link href>`は`rel`の種類を
問わず対象とする。CSSのescape、`<object><param value>`、JavaScriptが組み立てるURL、
上限を超えた`iframe srcdoc`の中身など、検査で判定しきれない箇所はCSPとsandboxで遮断する
多層防御とし、リリース確認でCSPとsandboxが実際に効いていることを確認する。

アップロードされたHTMLの内容は改変せず、単一のprivate Blobとして保存する。
表示サービスは同じHTMLへHTTPレスポンスヘッダーでCSPとsandboxを強制する。
`meta refresh`、`base href`、ページ内リンク以外の相対リンク、またはリンク先が
`data:`、`file:`、未許可の独自schemeである場合は、検出箇所を書き換えず、
アップロード自体を拒否する。

### 6.3 リンク

外部リソースの自動読み込みは禁止するが、利用者がクリックする外部リンクは
次の条件で許可する。

- 絶対URLの`https://`と`http://`は許可リストなしで許可する。
- `#section`など同一ページ内リンクは許可する。
- `javascript:`リンクは受け付けるが、CSPとsandboxにより動作させない。
- `data:`、`file:`、その他のschemeをリンク先に使うHTMLは拒否する。
- ページ内リンク以外の相対リンクと`base href`を含むHTMLは拒否する。
- `meta refresh`を含むHTMLは拒否する。
- `target`省略時と`target="_self"`(空の`target`を含む)のリンクはiframe内でも開かない。
  アプリ画面のCSP(`frame-src`)は表示サービスのオリジンだけを許可するため、iframe内の
  外部サイトへの遷移はブラウザがブロックする。外部サイトがアプリ画面の中に表示されて
  アプリの一部に見えることを防ぐためである。
- 利用者は右クリックの「新しいタブで開く」(Ctrl+クリック、ホイールクリックを含む)で
  リンク先を開く。資料表示画面にこの操作と、表示が消えた場合の「表示をやり直す」を案内する。
- `target`省略・`_self`の外部リンクを検出した場合は`same_frame_link_blocked`を警告する。
  `<base target>`で新しいタブが既定になっているリンクは警告しない。
- `target="_blank"`は新しいタブで開く。
- `target="_top"`と`target="_parent"`は無効化し、アプリ画面を維持する。
- アプリ独自の確認画面とリンククリック監査は設けない。
- `Referrer-Policy: no-referrer`を適用する。

URL解析には標準のURLパーサーを使い、scheme名の大文字小文字、空白、文字参照などを
正規化したうえで判定する。

## 7. システム構成

```mermaid
flowchart LR
  U["社内PC<br>最新版Edge"] -->|社内NW / VPN| EA["Container Apps Easy Auth<br>認証sidecar"]
  EA -->|X-MS-CLIENT-PRINCIPAL| APP["React Router Web<br>Azure Container Apps"]
  U -->|社内NW / VPN| VIEW["HTML表示サービス<br>別オリジン<br>Azure Container Apps"]
  EA --> ENTRA["Microsoft Entra ID<br>roles・groups"]
  APP --> DB["Azure Database for<br>PostgreSQL Flexible Server"]
  APP --> BLOB["Azure Blob Storage<br>private"]
  APP --> QUEUE["Azure Storage Queue"]
  QUEUE --> WORKER["プレビュー生成Job<br>Azure Container Apps"]
  WORKER -->|HTTPS: HTML / JPEG| RENDER["撮影サービス<br>Azure Container Instances"]
  MAINT["保守Job<br>Azure Container Apps"] --> DB
  MAINT --> BLOB
  MIGRATE["Migration Job<br>Azure Container Apps"] --> DB
  WORKER --> BLOB
  WORKER --> DB
  VIEW --> BLOB
  VIEW --> DB
```

### 7.1 Webアプリ

- React Router Framework Mode、SSR有効、RSC不使用
- Azure Container Appsのcontainer appとして実行し、組み込み認証(Easy Auth)の
  Microsoft Entra ID providerを有効にする
- 認証、認可、アップロード受付、一覧、管理、監査画面を担当
- 保護対象loader/actionの先頭で`requireUser(request)`を呼ぶ
- `requireUser`は`X-MS-CLIENT-PRINCIPAL`をBase64 decodeし、Zodで構造検証した後、
  `oid`、`tid`、`roles`、複数の`groups`を抽出する
- Easy Authのclaim mappingに備え、短縮名とMicrosoftのURI形式claim typeを明示的な
  allowlistで扱う。未知のclaim typeは認証・認可へ使用しない
- `tid`が構成値と異なる場合、または`User`・`Admin`がない場合は拒否する。所属は任意の属性で、
  無くても拒否しない
- cookie認証のすべてのmutation actionで`assertSameOrigin(request)`を呼ぶ。`Origin`を
  設定済みの公開オリジン(`APP_ORIGIN`)と完全一致で比較し、`request.url`とは比較しない
  (ingressがTLSを終端するため、Webから見た`request.url`のschemeは`http`になる)。
  React Routerの組み込みCSRF検査にも、`APP_ORIGIN`のhostだけを許可Originとして渡す
- URLパラメーター、FormData、検索条件をZodで検証する
- アップロードは`POST /documents`へ`application/octet-stream`で送り、UTF-8
  ファイル名は`X-File-Name`へbase64urlで格納する
- `Content-Length`の事前検査に加え、streaming中も10MBを超えた時点で中止する

#### 7.1.1 Easy Auth設定

Container Appsの`authConfigs`(`Microsoft.App/containerApps/authConfigs`)をBicepで管理し、
portal上の手変更を正本にしない。

- platform authenticationを有効にし、Microsoft Entra ID providerだけを使用する
- single-tenant issuerを指定し、許可するtoken audienceをこのWebアプリ登録に限定する
- 未認証要求はWeb向けにMicrosoft Entra IDへ`302`でリダイレクトする
- 認証除外pathは`/`、`/auth/login`、`/health`と、匿名で表示する画面が読み込む静的ファイル
  (`/assets/*`、`/favicon.svg`)だけとする。業務routeは除外しない。`/assets/*`はbuildが出力する
  CSS・JavaScriptで、秘密情報・業務データを含まない。除外しないと、ログイン前の画面で
  CSS・JavaScriptがEntra IDへ転送されて読み込めない
- ログイン前の画面からのfetch(`/auth/login.data`への送信、`/__manifest`のroute探索)は
  認証除外pathに含めない。ログインformはブラウザ標準の送信(document全体の遷移)だけを使う
- 認証除外pathへの要求には、ログイン済みでもEasy Authが利用者情報(`X-MS-CLIENT-PRINCIPAL`)を
  付けない(stagingで確認)。そのため`/`と`/auth/login`は、ログイン済みの利用者にも未ログイン画面を
  表示する(§5.1「ログイン済みの場合は初期画面へ遷移する」は`AUTH_MODE=dev`でだけ成り立つ)。
  ログイン後の画面から`/`へ戻す導線は置かず、ヘッダーのアプリ名はログイン中`/app`を指す
- `/.auth/login/aad`と`/.auth/logout`を使用し、アプリ独自callbackを公開しない
- Microsoft Graphを呼ばないためToken Storeを無効にし、client secretも設定しない
  (IDトークンだけを受け取る)
- Easy Auth設定とアプリ設定`ENTRA_TENANT_ID`を同じtenantへ固定する
- Entra IDのエンタープライズアプリで「割り当てが必要」を有効にする

ログイン後の戻り先とログアウト後の戻り先は、`safeInternalPath`で検証したアプリ内pathと
構成済み`APP_ORIGIN`から生成する。利用者入力の絶対URLをEasy Authへ渡さない。

#### 7.1.2 App Role・グループクレーム設定

WebのEasy Authが使うアプリ登録で、IDトークンへ次を発行する。

| claim | 用途 | 値 |
|---|---|---|
| `oid` | 安定した利用者ID、owner判定 | Entra user Object ID |
| `tid` | tenant固定 | 環境別tenant ID |
| `roles` | 業務認可 | `User`、`Admin` |
| `groups` | 所属表示・監査(任意) | 所属コードの文字列。複数可。発行しない環境では省略 |
| `name`、`preferred_username`等 | 画面・監査時点表示 | 認可キーにしない |

所属を発行する環境では、`groupMembershipClaims`は`ApplicationGroup`とし、このアプリに
割り当てた所属グループだけを発行する(グループのアプリへの割り当てにはEntra ID P1以上が必要)。オンプレAD同期グループでは、管理者確認後に`sam_account_name`、
`dns_domain_and_sam_account_name`、`netbios_domain_and_sam_account_name`のいずれか1形式へ
統一する。クラウド専用グループ名も必要な場合だけ`cloud_displayname`を追加する。
`emit_as_roles`は設定しない。`ApplicationGroup`では入れ子グループ経由のmembershipを
前提にせず、利用者を対象所属グループの直接memberとして管理する。

発行値が`ZAA535-A`形式かdomain付き形式かはEntra管理者の確認結果で1つに固定する。
アプリは複数所属を保持し、順序には意味を持たせない。グループ名は変更され得るため、
資料ownerや認可の主キーには使わない。JWTのgroup overageや所属が0件の場合も拒否せず、
tokenに載っていた分だけを所属として扱う。Graph権限を追加してrequest中に補完するfallbackは
設けない。

### 7.2 HTML表示サービス

- アプリ本体とは異なる専用オリジンで稼働する。
- アプリのセッションCookieを受け取らない。
- Node.js標準HTTPサーバーで実装し、`GET /health`と`POST /display`だけを公開する。
- アプリJavaScriptが生成する一時的なhidden formから、署名付き表示grantを
  `application/x-www-form-urlencoded`のPOST bodyでiframeへ送る。
- POST bodyは最大8KB、`Origin`はアプリオリジンだけを許可し、grantの有効期間は
  60秒とする。URL、クエリ文字列、Cookieではgrantを受け取らない。
- grantはEd25519で署名し、資料ID、操作利用者の`oid`と`tid`(tenant ID)、
  操作時点のメールアドレス、有効期限、ランダムnonce、`keyId`を含む。Blobキーと
  ファイル名は含めない。`tid`はDisplayが閲覧監査の`actor_tenant_id`を保存するために
  使う。メールアドレスとして解釈できないclaimの場合、メールアドレスは`null`とする。
- grantは有効期限内であれば再利用できる。iframeの再読込で同じgrantが再POSTされるため、
  単回使用にはしない。
- grantの署名、期限、対象資料を検証し、DBで資料が`active`であることを再確認する。
- 有効かつ削除されていないHTMLをBlobから取得した後、閲覧成功監査を保存してから返す。
- grantとPOST bodyをアプリケーションログ、ingressログ、エラーログへ記録しない。
- 表示用レスポンスへ強制CSPとsandboxを設定する。
- アプリオリジン以外からの埋め込みを拒否する。

コピー対象はアプリ側の固定URLであり、短期grant付き表示URLはコピー対象にしない。

### 7.3 Blob Storage

少なくとも次の領域を分離し、資料IDからキーを決定的に導出する。

- 非公開HTML: `html/{documentId}/document.html`
- プレビュー画像: `preview/{documentId}/preview.jpg`

すべてprivate containerとし、利用者へBlob SAS URLを直接公開しない。Blobキーは
DBへ保存しない。サービス間はManaged Identityを使用する。production、stagingとも
LRSを使い、ゾーン冗長と別リージョン複製は行わない。

### 7.4 PostgreSQL

Azure Database for PostgreSQL Flexible Serverを使い、資料メタデータ、表示状態、
監査履歴を保存する。HTML本文とプレビュー画像はDBへ保存しない。

- productionはGeneral Purpose、2 vCore、8GB memory、初期storage 32GBとする。
- stagingはBurstable B1ms、1 vCore、2GB memory、初期storage 32GBとする。
- production、stagingともHAとゾーン冗長は使用しない。
- productionはstorage自動拡張を有効にし、使用率70%で警告、85%で緊急通知する。
- Node.jsからは`pg`を使い、ORMは導入しない。
- loader/action、service、repositoryの順に分離し、SQLはrepositoryの`.server.ts`へ置く。
- Web、Display、Preview、Maintenanceは別々のManaged Identityを使い、Entra IDの
  access tokenを`pg`のpasswordとして接続する。DB roleは用途別に最小権限とする。
- マイグレーションは`node-pg-migrate`を使い、専用Managed IdentityのMigration Jobが
  デプロイ前に1回実行する。runtime identityにはDDL権限を与えない。
- 各Managed IdentityのDB role作成と最小権限の付与は、PostgreSQLのEntra管理者にした専用
  Managed IdentityのDB初期設定Jobが冪等に行う。テーブル単位の権限はmigrationが用途別の
  まとめ役role(`siryou_mite_runtime`・`siryou_mite_maintenance`)へ与えるため、DB初期設定Jobを
  Migration Jobより先に実行する。
- access tokenは約1時間で失効するため接続文字列へ入れず、接続ごとに取得して使う。
  Azure上の全実行単位でManaged Identity接続を必須とし、passwordを接続文字列へ書かない。
- productionのマイグレーションはforward-onlyかつ新旧アプリに対して互換にし、
  破壊的変更は複数リリースへ分け、自動down migrationは行わない。

### 7.5 Storage Queueとプレビューワーカー

- 表示準備の完了後、Webアプリがプレビュー生成メッセージをStorage Queueへ送る。
- Container Apps Jobはキューにメッセージがある場合だけ起動し、通常は停止する。
- 撮影(Chromium)はPreview Jobの中では行わず、Azure Container Instances(ACI、標準SKU)で
  常駐する撮影サービスへ任せる。Preview JobはHTMLを送り、JPEGを受け取るだけとする(Q-066)。
  - 撮影サービスはQueue・DB・Blob・Key Vaultの権限を持たない。Managed IdentityはACRからの
    image取得にだけ使う。外向きの通信はNSGですべて拒否する(§8)。
  - 撮影サービスはVNet内のプライベートIP(ACIが割り当てる)で待ち受け、Preview Jobの
    サブネットからのHTTPSだけを受け付ける。証明書は自己署名で、Preview Jobはその証明書だけを
    信頼する。
    呼び出し元は共有トークン(`Authorization: Bearer`)で確かめる(§9.5)。
  - 撮影のたびにChromiumを起動し、撮影が終わったら閉じる。コンテナは使い回すため、
    Chromium sandboxが破られた場合は、仕込まれたプログラムがコンテナの再起動まで残り、
    その間に撮影する他の資料のHTMLを見る・プレビュー画像を差し替えることがあり得る。
    外向きの通信と業務データの権限が無いため外部への持ち出しは起きず、この残留リスクは
    受け入れた(2026-11-20、Q-066)。
  - 撮影サービスは1件ずつ撮影し、撮影中の要求は503で断る。断られたメッセージはQueueの
    再配信で再試行する。
- 処理は同じメッセージを複数回受け取っても結果が壊れないようにする。
- 最大3回試行し、3回失敗した場合はプレビュー状態を`failed`へ変更する。
- 恒久失敗時はエラー分類を監査・運用ログへ記録してメッセージを削除し、
  専用の失敗キューは設けない。
- 撮影サービスは非root、短いtimeout、CPU・メモリ上限を使う。
- プレビュー生成ブラウザはJavaScript無効、外部ネットワーク接続なしで実行する。
- Preview Jobは処理ごとに破棄できる構成とする。
- Queueメッセージは`schemaVersion`と`documentId`だけを含む。
- visibility timeoutは60秒、1メッセージの処理上限は30秒、Job実行上限は45秒とし、
  1実行で1メッセージだけを処理する。
- `dequeueCount`で最大3回を判定し、3回目の失敗でDBを`failed`へ更新して
  監査を保存した後、メッセージを削除する。
- Playwright公式Ubuntu imageをPlaywright versionと一致させて固定し、非root、
  Chromium sandbox有効、service worker無効、JavaScript無効で実行する。
- 1280x720 viewport、白背景、animation無効、viewport範囲だけをJPEGで撮影する。
  描画timeoutは10秒とし、品質を下げても1MB以下にならない場合は`failed`とする。
- Chromium sandboxが有効であることを実行環境で確認するsecurity spikeをPreview実装の
  完了条件とし、sandbox無効でしか起動できない構成は採用しない。Container Apps Jobでは
  コンテナのseccompが非特権のuser namespaceの作成を拒否するためsandboxを使えず
  (2026-11-15にstagingで確認)、ACIの標準SKUでは使えることを2026-11-15に確認した。
  dynamic sessionsでも使えたが、待機セッションを最低1つ置く必要があり、専用のE16インスタンスが
  常時課金されるため採らなかった(Q-066)。

### 7.6 実行単位とコンテナimage

- Web、Display、各Jobはすべて同じContainer Apps環境で実行する(Q-064)。WebとDisplayは
  同じNode.js用Docker imageを異なるcommandとManaged Identityで使う。
- 撮影サービス(Azure Container Instances)はChromiumを含む専用Dockerfileと
  専用imageを使う。
- Preview Job、Migration Job、Maintenance Job、DB初期設定JobはWeb・Displayと同じ
  Node.js imageを使う。
- 7つのAzure実行単位(ACIの撮影サービスを含む)に対し、コンテナimageは
  2種類だけとする。
- production WebとDisplayはそれぞれ0.5 vCPU、1GB、最小1・最大3レプリカとする。
  アップロード上限の判定はDBで行うため、Webを複数レプリカにしても上限は崩れない。
- staging WebはEasy Authの結合試験で起動待ちを避けるため最小1レプリカとする。
  staging Displayも最小1レプリカとする。0レプリカからの起動は最初の応答まで約45秒かかり
  (2026-11-15にstagingで計測)、有効期間60秒の表示grant(§7.2)に対して余裕がないため。
- Preview Jobは0.5 vCPU、1GB、最大2件並列とする。撮影サービスの各セッションは1 vCPU、2GB、
  プール全体で同時4セッションまでとする。
- Migration・Maintenance・DB初期設定Jobは0.5 vCPU、1GB、並列実行しない。
- Container Apps環境のゾーン冗長はproduction、stagingとも使用しない。

### 7.7 定期保守Job

Maintenance Jobを毎日UTC 18:00（JST 03:00）に実行する。Blob削除失敗資料を
`blob_cleanup_pending`で抽出して冪等に再試行し、削除済み資料の最小メタデータと
監査履歴を1年経過後に削除する。Blob削除が完了していない資料メタデータはpurgeしない。

## 8. ネットワーク設計

- Azure regionはJapan Eastとする。
- 利用者向けアプリとHTML表示オリジンは社内ネットワークからだけ到達可能にする。
- 在宅勤務者は会社VPNまたは承認済み社内接続基盤を経由する。
- PostgreSQLとBlob Storage（Storage Queueを含む）はprivate endpointを使用する。
- Container Appsから各Azureサービスへは用途別のManaged Identityで接続する。
- Container Apps環境は内部環境(internal environment)としてVNetへ配置する。WebとDisplayは
  external ingress(環境の外から受ける設定。内部環境ではVNetと社内ネットワークだけが
  対象で、インターネットへは公開されない)で受信する。PostgreSQL、Storageの
  public network accessは無効化する。
- ACRだけはGitHub-hosted runnerからpushするため、認証付きpublic endpointを有効にする。
  ACR管理者accountは無効化し、runtimeはManaged Identityの`AcrPull`を使う。
- HTML表示サービス、プレビューワーカー、撮影サービスから外部インターネットへの通信を
  禁止する。撮影サービス(ACI)の専用サブネットは、Preview Jobのサブネットからの撮影要求
  (HTTPS)だけを受け付け、外向きの通信をすべて拒否する。
- Entra IDやAzure管理サービスへの必要な通信は、対象コンポーネントごとに限定する。
- WebとDisplayには会社の異なるカスタムドメインを使う。正式なホスト名と証明書は
  環境別Bicepパラメーターとし、リポジトリへ実値を保存しない。

最初の検証環境(staging)は、会社の正式なテナントとは別の開発用テナントに作る。社内
ネットワークが無いため、次の点だけ上記と異なる(手順と未検証点は`docs/OPERATIONS.md`)。

- WebとDisplayは公開エンドポイントにし、許可したIPアドレスからだけ受け付ける。
  そのためContainer Apps環境は内部環境にせず、ホスト名はAzure既定のもの
  (`*.azurecontainerapps.io`)を使う
- VNet、サブネット、Private DNSゾーンはBicepで新規作成する。新しいVNetには既定の
  外向き通信が無いため、Container Apps環境のサブネットにNAT Gatewayを付け、
  NSGでインターネットへの通信を拒否する(イメージ取得・Entra ID・監視の宛先だけ許可)。
  撮影サービス(ACI)は専用サブネット(snet-aci)に置き、外向きの通信をすべて拒否する
- PostgreSQL、Storage、Key Vaultのprivate endpoint限定とManaged Identity接続は設計どおり

## 9. セキュリティ設計

### 9.1 信頼境界

次をすべて信頼しない入力として扱う。

- HTML本文
- ファイル名、拡張子、Content-Type
- HTMLの`title`
- URLパラメーター
- FormData
- 外部リンクURL
- Blob StorageとStorage Queueなど外部サービスの応答

`X-MS-CLIENT-PRINCIPAL`は、Easy Authを迂回してWeb containerへ到達できないことを条件に
信頼する。受信経路をContainer Appsのingress(環境のEnvoy proxyと、各レプリカの認証sidecar)に
限定し、同名headerをクライアントが自由に注入できるlocal・sidecar・別ingressを
productionへ設けない。Webでは、認証sidecarを通らずにアプリへ届く可能性があるDaprを
有効にしない。同じ環境の他のアプリからの呼び出しもproxyと認証sidecarを通るが、同じ環境の
コンテナがWebのレプリカへ直接接続できないことはAzureの文書で保証されていない。
信頼できないHTMLを描画するChromiumは、同じ環境のコンテナではなく、業務データの権限と
外向きの通信を持たないACIの撮影サービスで動かし、Chromium sandboxも有効にする
(§7.5、Q-064、Q-066)。撮影サービスはコンテナを使い回すため、sandboxが破られた場合に
他の資料の撮影へ影響し得る残留リスクを受け入れている(§7.5)。headerのJSON構造と
必須claimはアプリでも検証するが、アプリ自身がトークン署名を再検証する構成ではない。

### 9.2 表示制御

表示サービスは、少なくとも次の意図を持つCSPをHTTPレスポンスヘッダーで付与する。
実装時には最新版Edgeで結合テストを行い、最終値を確定する。

```text
default-src 'none';
script-src 'none';
connect-src 'none';
frame-src 'none';
object-src 'none';
form-action 'none';
base-uri 'none';
style-src 'unsafe-inline';
img-src data: blob:;
font-src data:;
frame-ancestors <アプリオリジン>;
sandbox allow-popups allow-popups-to-escape-sandbox;
```

アプリ側の`iframe`にも`allow-popups`と`allow-popups-to-escape-sandbox`だけを
追加したsandboxを指定する。これは利用者がHTML内の`target="_blank"`リンクを
新しいタブで開くための許可であり、script、form、download、same-origin、
`target="_top"`・`target="_parent"`による親画面遷移は許可しない。
表示サービスではアプリ本体用の`X-Frame-Options: DENY`を流用せず、
`frame-ancestors`でアプリオリジンだけを許可する。

### 9.3 初期リリースのファイル安全性

- 初期リリースではDefenderなどの非同期マルウェア検査を使用しない。
- 受け付ける形式を単一HTML、UTF-8、最大10MBに限定する。
- HTMLは単一のprivate Blobへ保存し、表示サービスだけを経由して配信する。
- JavaScriptと外部resourceをCSPとsandboxで無効化する。
- 表示とプレビュー生成には会社管理下の更新済みEdgeまたはChromiumを使用する。
- ZIP、複数asset、HTMLのダウンロード、JavaScript実行を追加する場合は、
  マルウェア検査の導入を改めて脅威分析する。

### 9.4 脅威と対策

| 脅威 | 主な対策 |
|---|---|
| HTMLによるセッション窃取 | 別オリジン、Cookie非共有、CSP、sandbox |
| JavaScript実行 | `script-src 'none'`、sandbox |
| 外部への情報送信 | fetch系禁止、外部resource禁止、表示サービスの外向き通信禁止 |
| 自動転送 | `meta refresh`をアップロード時に拒否 |
| 危険なリンク | scheme検証、`data:`・`file:`・独自schemeを拒否 |
| ID推測 | 暗号学的に推測困難なランダム資料ID |
| IDOR | 資料取得・削除直前のサーバー認可 |
| CSRF | cookie認証mutationの同一オリジン検証 |
| principal header偽装 | Easy Authを迂回できないContainer Apps受信経路、Dapr無効、header構造・tenant検証 |
| group overage・欠落 | 所属は認可に使わない任意属性とし、欠落時は監査履歴の所属が空になるだけに留める。発行する場合はApplicationGroupへ限定 |
| 悪意あるHTML | 形式・リンク検査、CSP、sandbox、別オリジン |
| プレビュー生成攻撃 | 別ワーカー、非root、ネットワーク遮断、資源制限、timeout |
| 大容量・資源枯渇 | 10MB上限、ユーザー・全体容量上限、頻度・同時実行制限、監視 |
| grant漏えい | no-referrer、60秒表示grant、POST body、body非記録、private network |

### 9.5 暗号化とシークレット

- 保存時暗号化はAzure標準のMicrosoft管理キーを使用する。
- アプリ、表示サービス、Azureサービス間の通信はTLSとする。Preview Jobと撮影サービス(ACI)の
  間はVNet内だが、利用者のHTMLが載るためTLSにする。撮影サービスの証明書は自己署名
  (ECDSA P-256、SANに固定のDNS名`preview-renderer.siryou-mite.internal`、有効期限10年。
  ACIのIPは指定できず変わり得るため、IPは入れない)とし、Preview Jobはその証明書だけを
  信頼する。証明書・秘密鍵・共有トークンは`infra/scripts/generate-renderer-tls.mjs`で作り、
  デプロイ時の環境変数から渡す(ACIはKey Vault参照を持たないため、秘密鍵とトークンは
  secure環境変数で渡す)。
- HTML内で利用者がクリックする遷移先は`http:`の場合がある。この通信はアプリが
  管理するサービス間通信ではなく、遷移先の安全性と機密性を保証しない。
- grant署名用Ed25519秘密鍵とログ用HMAC鍵は環境ごとにKey Vaultで管理する。
- Container AppsのKey Vault参照から環境変数へ渡し、アプリコードからKey Vault APIを
  直接呼ばない。Webだけがgrant秘密鍵を持ち、Displayは公開鍵だけを持つ。grant署名鍵は
  `keyId`で新旧鍵を併用してrotationする。
- token、Cookie、`X-MS-CLIENT-PRINCIPAL`全文、表示grant、request body、URLのクエリ文字列を
  ログへ記録しない。
- HTML本文、プレビュー、ファイル名をログへ記録しない。

## 10. 処理フロー

### 10.1 アップロード

1. `requireUser(request)`で認証する。
2. `assertSameOrigin(request)`で同一オリジンを検証する。
3. PostgreSQL transactionとadvisory lockを使い、ユーザー・システム単位の件数と
   容量、ユーザー単位の頻度と同時実行制限を競合なく確認する。システム全体の
   upload判定は直列化する。容量の判定には実byte数が要るため、枠の確保は4.の
   読み込み後に行う(Q-013)。byte数に依存しない頻度と同時実行は、本文を読む前にも
   判定し、上限に触れている要求は本文を読まずに拒否する(Q-067)。
4. raw bodyと`X-File-Name`をZodとstreaming上限で検証し、拡張子、サイズ、UTF-8、
   空ファイルを確認する。
5. `parse5`でbrowser相当のtreeへ解析し、`meta refresh`、`base href`、相対リンク、
   禁止scheme、外部resourceを検証する。通常のHTML構文誤りは警告とし、UTF-8不正、
   空ファイル、10MB超過、parserの致命的失敗は拒否する。HTMLは書き換えない。
6. Node.jsの`randomUUID()`でUUID v4資料IDを発行し、HTMLをprivate Blobへ保存する。
7. PostgreSQLへ`active`、プレビュー状態`pending`として保存する。
8. Storage Queueへプレビュー生成メッセージを送る。
9. Queue送信に失敗した場合はプレビュー状態を`failed`へ変更する。
10. 資料表示画面へ案内する。

### 10.2 入力またはプレビュー処理失敗

- 形式不正、`meta refresh`、`base href`、ページ内以外の相対リンク、禁止schemeは
  保存せず、短い日本語エラーを表示する。
- 保存処理に失敗した場合は、不完全なBlobとDBレコードを削除する。
- Queue送信に失敗した場合も資料は閲覧可能にし、代替画像を使う。
- プレビュー生成の一時障害はStorage Queueで最大3回試行する。
- 3回失敗した場合は`failed`として代替画像を表示し、手動再実行は設けない。
- 処理の成功・失敗は監査履歴へ残す。

### 10.3 閲覧

1. アプリ側固定URLで`requireUser(request)`を実行する。
2. 資料が`active`で、削除されていないことを確認する。
3. 対象資料と操作利用者を含む60秒有効な表示grantを発行する。
4. アプリJavaScriptがhidden formを生成し、別オリジンの`POST /display`をsandbox付き
   `iframe`へtarget指定して、POST bodyでgrantを送る。
5. 表示サービスがOrigin、body上限、grant、資料状態を再検証し、資料IDから導出した
   Blobを取得する。
6. 表示サービスがgrant内の利用者情報で閲覧成功監査を保存する。監査保存に失敗した
   場合はHTMLを返さない。
7. 表示サービスがHTMLを返す。JavaScript無効時の手動POST fallbackは設けない。

署名検証を通ったgrantに対する資料不存在・削除済み(`denied`)とBlob取得失敗
(`failed`)は、表示サービスで監査する。署名検証を通らないgrant(不正・期限切れ)は
監査へ残さず、運用ログだけに記録する(§15.1)。

### 10.4 削除

1. `requireUser(request)`と`assertSameOrigin(request)`を実行する。
2. オーナーまたは管理者であることをデータ更新直前に確認する。
3. DBトランザクション内で資料を`deleted`へ変更し、削除対象情報を消去して、
   削除監査を保存する。監査保存に失敗した場合はトランザクションをrollbackする。
4. commit後、資料IDから導出したHTMLとプレビュー画像をBlobから削除する。
5. Blob削除に失敗しても閲覧禁止は維持し、運用エラーを記録して定期削除処理で
   冪等に再試行する。
6. 資料ID、オーナー内部ID、登録・削除日時、削除実行者内部ID、`deleted`状態を
   1年間保持する。

削除済みURLは再利用せず、「資料が見つかりません」と表示する。権限や存在有無を
推測しにくくするため、一般利用者には削除済みと未存在を同じ表示にする。

## 11. 状態モデル

### 11.1 資料状態

```mermaid
stateDiagram-v2
  [*] --> active: validation and Blob save succeeded
  active --> deleted: owner / admin delete
  deleted --> [*]
```

検証または保存に失敗したアップロードは資料レコードを残さず、失敗監査だけを保存する。
プレビュー状態は資料状態と分け、`pending`、`ready`、`failed`を持つ。プレビュー
失敗は資料本文の閲覧を妨げない。

## 12. データモデル

### 12.1 `documents`

| 項目 | 概要 |
|---|---|
| `id` | 推測困難なランダム資料ID |
| `owner_subject_id` | Entra内部識別子 |
| `owner_email_at_upload` | アップロード時のメールアドレス。削除時に消去 |
| `original_file_name` | 元ファイル名。削除時に消去 |
| `title` | HTML titleまたはファイル名。削除時に消去 |
| `byte_size` | HTMLのbyte数。削除時に消去 |
| `status` | 資料状態 |
| `preview_status` | プレビュー状態。削除時に消去 |
| `warning_codes` | 無効化される機能の分類。削除時に消去 |
| `created_at` | UTC登録日時 |
| `deleted_at` | UTC削除日時 |
| `deleted_by_subject_id` | 削除実行者 |
| `blob_cleanup_pending` | Blob削除の再試行が必要か |

### 12.2 `audit_events`

| 項目 | 概要 |
|---|---|
| `id` | 監査イベントID |
| `occurred_at` | UTC発生日時 |
| `action` | `upload`、`view`、`delete`、`admin_operation` |
| `result` | success、denied、failed |
| `document_id` | 対象資料ID |
| `actor_subject_id` | Entra内部識別子 |
| `actor_tenant_id` | 操作時点のEntra tenant ID |
| `actor_email_at_event` | 操作時点のメールアドレス |
| `actor_group_values` | 操作時点の所属コード配列(所属を発行しない環境では空) |
| `actor_roles` | 操作時点のApp Role配列 |
| `correlation_id` | 一連の処理を追跡するランダムID |
| `error_category` | 秘密情報を含まない分類。値は下記の一覧に限る |
| `retain_until` | 1年後の削除予定日時 |

`action`の使い分け:

- `upload`: アップロードと、その続きであるプレビュー生成の結果。プレビュー生成の行は
  アップロード監査の操作者を引き継ぎ、`actor_email_at_event`を`null`とする
- `view`: 表示サービスでの閲覧
- `delete`: 所有者による削除と管理者による強制削除。強制削除は`actor_roles`と、
  資料のオーナーと操作者の不一致で判別する
- `admin_operation`: 管理画面の検索と監査履歴の閲覧

`error_category`の値は次に限る: `validation_failed`、`html_inspection_failed`、
`quota_exceeded`、`rate_limited`、`not_authenticated`、`not_authorized`、
`document_not_found`、`grant_invalid`、`grant_expired`、`storage_failed`、
`queue_failed`、`preview_timeout`、`preview_failed`、`database_failed`、`internal_error`。

メールアドレス形式として解釈できない`email`/`preferred_username` claim(UPNなど)は、
`documents`と監査へ`null`として保存し、処理自体は成功させる。認可には`oid`だけを使う。

HTML本文、質問・回答全文、token、Cookie、principal header全文、ファイル名、IPアドレスは監査イベントへ
保存しない。監査イベントは追記専用とし、通常のアプリ操作から更新・削除できない。

## 13. ルート案

| URL | 用途 |
|---|---|
| `/` | 未ログイン画面 |
| `/app` | 初期画面、所有資料一覧 |
| `/documents` | アップロードaction |
| `/documents/:documentId` | 資料表示画面 |
| `/documents/:documentId/preview-status` | プレビュー状態resource route |
| `/documents/:documentId/preview` | プレビュー画像resource route。`ready`の資料だけ、閲覧認可を通したうえでBlobを中継して返す(Blobは公開しない) |
| `/documents/:documentId/delete` | 所有者・管理者削除action |
| `/admin/documents` | 全資料の検索・管理 |
| `/admin/audit` | 監査履歴の検索 |

表示サービスは別ホストで、`GET /health`と60秒grantをPOST bodyで受ける
`POST /display`だけを公開する。

## 14. エラー方針

- 利用者には短い日本語メッセージを表示する。
- stack trace、Blobキー、DB情報、内部URL、外部サービス応答を表示しない。
- 画面へ相関IDを表示し、運用担当者がログを検索できるようにする。
- 資料不存在、削除済み、閲覧不可を一般利用者向けには区別しすぎない。
- 外部サービスにはtimeoutを設定する。
- HTMLの解析または安全性検査に失敗した場合、未検査のHTMLを保存・表示する
  fallbackは設けない。

## 15. 監査・ログ

### 15.1 監査履歴

- 保存期間は1年
- アップロード、閲覧、削除、管理操作を記録
- 成功、拒否、失敗を記録
- ただし、操作者を検証できない要求の拒否は監査へ残さず、運用ログだけに記録する。
  対象は、未認証の要求、署名検証を通らない表示grant、GETで表示する画面(削除確認・
  管理画面)での拒否と入力エラー。検証前の利用者情報で監査行を作れること(なりすまし)と、
  要求を繰り返すだけで追記専用の監査領域を増やせることを防ぐため
- プレビュー状態の参照と定期保守Jobの処理は監査しない。保守Jobの結果は件数付きの
  運用ログと終了コードで監視する
- 管理者による監査履歴閲覧も記録
- アップロード、削除、管理操作は業務更新と監査を同じDBトランザクションで保存する
- 閲覧成功は表示サービスがHTMLを返す直前に保存する
- 監査保存に失敗した操作は成功させない
- CSV出力なし
- 期限経過後は定期処理で削除

### 15.2 運用ログ

stdoutへ1行1eventのJSONで出力する。相関IDはserver側でUUIDとして発行し、HTTP responseと
利用者向けerror画面にも表示する。ログ出力自体の一時失敗は業務処理を止めないが、
監査DB書き込み失敗は対象操作を失敗させる。

記録するもの:

- 相関ID
- 時刻
- 処理名
- 成否
- エラー分類
- 利用者`oid`をログ専用鍵でHMAC化した識別子
- Easy Auth認証・claim検証の結果分類。claim値そのものは記録しない

記録しないもの:

- HTML本文
- プレビュー画像
- 元ファイル名
- メールアドレスなどの個人情報
- access token、Cookie、`X-MS-CLIENT-PRINCIPAL`全文、groups・rolesの値、表示grant、
  request body、URLのクエリ文字列
- HTMLに含まれるリンクの完全なURL。検査結果はURLそのものではなく分類だけを記録

## 16. バックアップと削除

- PostgreSQLのpoint-in-time restoreとBlob soft deleteを7日間有効にする。
- RPOは24時間、RTOは8時間を目標とする。
- HA、ゾーン冗長、別リージョン複製は初期構成に含めない。
- 四半期ごとに復元試験を行う。
- 利用者が削除した資料は直ちに閲覧不能にする。
- 暗号化されたAzure内部の復旧用copyには削除後最大7日残る可能性がある。
- 通常のアプリ権限では復旧用copyを閲覧・復元できない。復元操作は運用管理者に限定し、
  監査対象とする。
- 削除済み最小メタデータと監査履歴は1年間保持する。
- 1年経過後の個人識別情報を自動削除する。削除直前の復旧用copyには、その後
  最大7日間残る可能性がある。

## 17. 監視

既存標準に加えて次を監視する。

- アップロード成功・失敗率
- アップロード時のHTML解析と安全性検査の処理時間
- Storage Queueのキュー長、最古メッセージ時間、再試行・恒久失敗件数
- プレビュー生成成功率と処理時間
- Blob、PostgreSQL、表示サービスのエラー率
- 表示grant検証失敗率
- Easy Authの認証失敗率、principal解析失敗、tenant不一致、App Role欠落、groups欠落・overage
- 監査書き込み失敗
- Blob使用量と資料件数。HTML合計40GBで警告
- PostgreSQL storage使用率。70%で警告、85%で緊急通知
- Web・Displayのhealth異常
- Preview・Migration・Maintenance Jobの失敗

監査書き込みに失敗した操作は成功扱いにしない。アップロード、削除、管理操作は
DBトランザクションをrollbackし、閲覧はHTMLを返さない。利用者には短いエラーと
相関IDを表示する。Azure Monitor Action Groupから運用担当者の共有メールアドレスへ
通知する。通知先実値は環境別Bicepパラメーターとし、Teams・電話通知は初期構成に
含めない。

## 18. テスト方針

### 18.1 単体テスト

- 拡張子、サイズ、UTF-8、空ファイルの検証
- 資料ID、owner、adminの認可
- 一般ユーザーによる他人の削除拒否
- `User`・`Admin` App Role判定と`Admin`の一般機能利用
- Easy Auth principalのBase64・JSON・Zod検証、mapped claim type、tenant不一致
- 複数`groups`の抽出、重複除去、所属なし・overageでも拒否しないこと
- 資料状態の`active`から`deleted`への遷移と、失敗時にレコードを残さないこと
- ユーザー・システム単位の件数と容量上限
- URLのscheme正規化と許可・拒否判定
- `meta refresh`、`base href`、ページ内以外の相対リンク、禁止schemeの拒否
- script、外部resource、フォーム、ダウンロードの無効化
- `http:`、`https:`、ページ内リンクを改変しないこと
- CSPとsecurity header
- 監査イベントの項目と個人・秘密情報の除外
- cursor pagination

### 18.2 結合テスト

GitHub Actionsではservice containerのPostgreSQLとAzuriteを起動し、実際のprotocolで
repository、Blob、Queue、migrationを検証する。本番Azure resourceには接続しない。

- PostgreSQLとBlob間の正常系・補償処理、削除時の機微項目消去
- Storage Queueの重複配信、最大3回の試行、恒久失敗時のメッセージ削除
- 表示grantの正常、60秒以内の再利用、期限切れ、対象資料不一致
- 削除直後の表示拒否
- プレビュー生成timeout

### 18.3 E2E

CIではEasy Authが付加するprincipal headerをfixtureで再現し、構造・tenant・App Role・
groupsの検証と未認証拒否を自動試験する。
productionで有効になり得る認証bypassやテスト専用ログインrouteは作らない。stagingへの
自動deploy後は認証不要health checkを実行し、実Entra IDログインはrelease確認時に
担当者がstagingで確認する。

- ログイン、アップロード、警告表示、資料表示、ログアウト
- 監査履歴の自分のアップロードの行に、Entra IDで割り当てた`User`・`Admin`が記録されること
  (所属を発行する環境では複数所属コードも)。Easy Authのトークンストアを無効にしているため
  `/.auth/me`は使えない(QUESTIONS Q-063)
- App Roleなし、不正tenantの要求が拒否されること。所属なしの利用者は利用できること
- URLを別ユーザーが開いて閲覧
- URLを知らない他人の資料が一覧へ出ない
- オーナー削除と削除後の閲覧不可
- 一般ユーザーの管理画面・強制削除拒否
- 管理者の検索、閲覧、強制削除、監査履歴閲覧
- JavaScriptが実行されないこと
- 外部resourceが読み込まれないこと
- HTTPS・HTTPリンクが確認画面を経由せず新しいタブで開き、target省略時はiframe内でも開かないこと
- `_top`と`_parent`でアプリ画面を遷移できないこと
- `data:`、`file:`、独自scheme、相対リンク、`base href`を含むHTMLのアップロード拒否
- プレビューtimeout、再試行、失敗時の代替画像

正式サポート対象は会社管理下PCの最新版Microsoft Edgeとする。

## 19. 実装・デプロイ設計

### 19.1 TypeScript buildと依存関係

- React RouterはFramework Mode、SSR有効、RSC不使用を維持する。
- Webは`react-router build`、Displayと各Jobは`tsc -p tsconfig.services.json`で
  `build/services`へ出力し、productionではcompile済みJavaScriptだけを実行する。
- HTML解析は`parse5`、DB接続は`pg`、migrationは`node-pg-migrate`を使う。
- Azure接続は`@azure/identity`、`@azure/storage-blob`、`@azure/storage-queue`を使う。
- local開発はDocker ComposeでPostgreSQLとAzuriteを起動する。
- `npm run verify`にservice typecheck/buildを含める。

### 19.2 Infrastructure as Code

Bicepを`infra/main.bicep`から開始し、network、Container Apps(Web・Display・各Jobと
Easy Authの`authConfigs`)、PostgreSQL、Storage、Key Vault、monitoringを
module分割する(`infra/modules/`)。Container Appsの作成時にイメージを取得できる必要が
あるため、基盤(ACRを含む)とアプリ・Jobの2段階でデプロイする。stagingとproductionは環境別parameter fileで同じmoduleを再利用する。
秘密値、tenant・client IDの実値、正式ホスト名、通知先メールアドレスはrepositoryへ
保存しない。

### 19.3 GitHub Actions

- GitHub-hosted runnerを使う。
- Azure認証はOIDCとし、client secretをGitHubへ保存しない。
- productionとnon-productionでsingle-tenant service principalを分け、repositoryと
  GitHub Environmentを完全一致させたfederated credentialを設定する。
- productionはGitHub Environmentの手動承認を必須にする。
- PRではverify、image build、Bicep validationを行い、deployしない。
- `main` mergeでstagingへ自動deployし、VNet内のMigration Jobとsmoke-test Jobを
  Azure管理APIから起動して終了状態を確認する。
- productionはstagingで検証した同一image digestを昇格し、Migration Job成功後に
  WebとDisplayのContainer Apps revisionを更新する。
- Workload Identity向けConditional Accessのlicenseと利用可能な制御は未確認事項とし、
  利用可能ならreport-onlyで検証後に適用する。固定IP制限は設けない。
- ACRへのpushだけは認証付きpublic endpointを使用する。private endpoint限定へ
  変更する場合はVNet内runnerへの設計変更が必要になる。

## 20. 将来のZIP対応

ZIP対応は初期リリースに含めないが、資料ID配下へ複数Blobを持てるキー設計にする。
実装時には少なくとも次を追加設計する。

- ZIP全体と展開後合計サイズの上限
- ファイル数、階層深さ、圧縮率の上限
- Zip Slip対策
- symlink、絶対path、親directory参照の拒否
- entry pointとなるHTMLの決定方法
- 同梱された画像、CSS、JavaScriptの扱い
- 各展開ファイルのマルウェア検査
- MIME sniffing対策
- 相対URL解決と資料間アクセスの分離

## 21. 未決事項

実装開始前または基盤詳細設計で次を決定する。

- WebとDisplayの正式な社内ホスト名、証明書、private DNS設定
- Entra IDで割り当てる実セキュリティグループ。本番で所属を発行するかどうかと、発行する場合の
  属性・形式(所属は任意属性のため、発行しなくてもアプリは動作する)
- Container Apps上のEasy Auth callbackと、内部環境での社内ネットワークからの到達性の検証結果
- 運用担当者の共有メールアドレスと当番体制
- Workload Identity向けConditional Accessのlicense・設定可否とreport-only検証結果
- ACI(撮影サービス)上でのChromium sandbox security spike結果(2026-11-15に診断用の
  ACIでは確認済み。stagingの撮影サービスでの確認が残る)
- Azureサービスの正式な費用見積もり

これらは環境固有値またはAzure上での検証結果であり、localでの業務機能実装開始を
妨げない。ただし、staging deploy前にホスト名・Entra設定・通知先を確定し、Preview
機能完了前にsecurity spikeを成功させ、本番リリース前に費用とConditional Accessを
確認する。
