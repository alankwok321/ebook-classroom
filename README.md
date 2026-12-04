# 課堂電子書（Classroom eBook Reader）

一個給老師和學生上課用的電子書網頁應用程式：

- **書櫃**：老師上載出版社提供的 **PDF** 或 **EPUB**（包括固定版面 EPUB），系統會自動製作封面。
- **開始上課**：系統產生 6 位數課堂代碼，學生在 iPad / MacBook 的瀏覽器輸入代碼和姓名即可加入（每班最多 60 人，可調整）。
- **同步翻頁**，有三種模式：
  - **鎖定**：學生只能看老師的頁面
  - **跟隨**：老師翻頁、放大或移動頁面時，學生的畫面自動跟着（鎖定模式亦然）；學生也可以自己翻頁，畫面會顯示「回到老師的頁面」按鈕
  - **自由**：學生自由閱讀
- **老師筆記即時同步**：筆、螢光筆、直線、方框、橡皮擦、雷射筆、復原、清除本頁。老師在哪一頁寫字，跟隨中的學生會自動翻到那一頁。支援 Apple Pencil，並有防誤觸（用過 Pencil 之後，手指不會畫出筆跡）。
- **學生功能**：舉手、自己的私人筆記（儲存在學生的裝置上）、顯示或隱藏老師筆記。
- **老師面板**：顯示在線學生、每位學生在第幾頁、誰舉了手，也可以一鍵放下所有舉手。
- **課堂記錄（只記錄筆記，不錄音）**：每節課老師的翻頁和每一筆筆跡都會連同時間記錄下來。課後老師（在書櫃的「課堂記錄」）和學生（用同一個課堂代碼）都可以**逐筆重溫**，可以拖動進度、調 1–8 倍速，也可以跳過停頓。
- **備課模式**：上課前先在書上寫好筆記，上課時學生會看到這些筆記。

介面以繁體中文為主，按 iPad 和 MacBook 的 Safari / Chrome 設計，並支援「加至主畫面」以全螢幕方式使用。

---

## 正式版本：Vercel + Firebase（目前部署方式）

網址：https://ebook-classroom.vercel.app（互動示範在 `/demo/`）

- **Firebase Realtime Database**（專案 `ebook-classroom`，新加坡）：書櫃、老師筆記、上課狀態、學生名單、課堂記錄
- **Firebase Authentication**：首頁只有一個「使用 Google 帳戶登入」按鈕：登入後，在老師或管理員名單內的帳戶會進入「我的班別」（老師頁），其他帳戶當作學生，輸入班別代碼加入班別。老師只限 `teacherEmails` / `admins` 名單內的電郵；學生用任何 Google 帳戶（通常是學校帳戶），名單會顯示學生的電郵。資料庫規則只接受以 Google 登入的學生加入班別。
- **Firebase Storage**：書本檔案和封面，由老師的瀏覽器直接上載（規則：`storage.rules`）；下載經 `/fbs/*`（Vercel 轉發到 Firebase Storage），所以不用設定 CORS
- 安全規則：`database.rules.json`
- 加入另一位老師：(1) Firebase 控制台 → Realtime Database → `teacherEmails` 加一項，鍵是電郵（把 `.` 換成 `,`），值是 `true`；(2) 在 `storage.rules` 的電郵名單加入同一個電郵，然後在 Firebase 控制台 → Storage → 規則發布
- 建置：`npm run vercel-build`（`--firebase` 會把 `web/src/api.js` 換成 `web/src/firebase/api-firebase.js`）


### 角色、班別和課堂記錄

- **管理員**（`admins`）：在「管理」頁新增或移除老師、設定管理員、建立班別，並把老師和書本分配到班別；可以看到所有班別和課堂記錄。
- **老師**（`teacherEmails`）：「我的班別」只顯示被分配的班別；可以在這些班別上載書本、備課、上課，並查看這些班別的課堂記錄。老師筆記按班別分開保存。
- **學生加入班別**：每個班別有固定的 6 位數「班別代碼」。學生在首頁選「學生」，先用 Google 帳戶登入，再輸入一次班別代碼（姓名會自動帶入 Google 名稱，可以修改）就會成為班別成員；之後在「我的班別」會自動看到老師正在上的課堂（「進入課堂」），以及這個班別所有已完成的課堂（「重溫」）。老師可以在班別頁查看學生名單、移出學生，或更換代碼。只有班別成員和該班老師可以開啟課堂和課堂記錄（資料庫規則）。
- **用電郵加入學生（像 Google Classroom）**：老師在班別的「學生」視窗輸入或貼上學生的 Google 電郵（可以一次多個）。學生第一次用這個電郵登入時會自動加入班別，不用班別代碼。未登入的學生會顯示為「等待學生第一次登入」，老師可以移除。資料：`classes/{班別}/invites/{電郵}` 及 `studentInvites/{電郵}/{班別}`。
- **個人資料**（`#/profile`，按右上角自己的名稱）：所有人都可以設定顯示名稱，並看到自己所屬的班別（學生：已加入的班別；老師：任教班別）。儲存後會更新使用者在所有班別的名稱。資料在 `profiles/{uid}`。學生加入班別時不用再輸入姓名，會用個人資料的名稱（預設是 Google 名稱）。
- **我的書櫃**：「我的班別」最前面的分頁，列出老師上載的書和老師所有班別的書。可以由書櫃直接開始上課或備課（書本在多於一班時會問用哪一班，未有這本書的班別會自動加入），或「加入／移出班別」。
- **整理次序**：按「整理次序」後拖動書本（滑鼠、手指或 Apple Pencil 都可以），或用箭咀移動，再按「完成」。次序儲存在老師自己的帳戶（`teacherShelf/{電郵}`），我的書櫃和各班書架都會用這個次序。
- **新增班別**：老師可以在「我的班別」按「新增班別」自行建立班別，會自動成為該班老師並得到班別代碼；班別老師可以重新命名班別，建立者（或管理員）可以刪除班別。管理員亦可以在「管理」頁建立任何班別並分配老師。
- **課堂記錄**：每節課的日期、班別、書本、老師、時長和出席學生，可以重溫或刪除。
- 第一位管理員要在 Firebase 控制台 → Realtime Database 的 `admins` 下加入（鍵是電郵，把 `.` 換成 `,`，值是 `true`）；之後都可以在「管理」頁操作。
- 上載書本檔案：任何已驗證的 Google 帳戶都可以上載檔案到 Storage，但只有老師和管理員可以把書本加入 App（由資料庫規則控制）。規則在 `storage.rules`。

`server/` 內的 Node 伺服器版本仍然可以照下面的方法部署到 Google Cloud Run。

## 互動示範（Vercel）

`web/demo-dist` 是一個不需要伺服器的示範版：老師和學生的畫面並排顯示在同一頁，伺服器在瀏覽器內模擬，所以可以部署在 Vercel 等靜態網站平台。重新產生示範版：`npm run build:demo`。

正式上課版本需要 WebSocket 伺服器（`server/index.js`），請按下面的步驟部署到 Google Cloud Run；Vercel 的 serverless functions 不支援長時間的 WebSocket 連線。

## 本機試用

需要 Node.js 20 或以上。

```bash
npm install
npm run build
TEACHER_PASSWORD=你的密碼 npm start
# 打開 http://localhost:8080
```

在同一部電腦開兩個瀏覽器視窗：一個用老師身份登入並按「開始上課」，另一個用學生身份輸入課堂代碼，就可以測試同步。
如果要用 iPad 連線到電腦測試，在 iPad 打開 `http://<電腦的 IP>:8080`。

## 部署到 Google Cloud Run

```bash
PROJECT=你的-gcp-project-id
REGION=asia-east2            # 香港
BUCKET=$PROJECT-ebook-data

gcloud config set project $PROJECT
gcloud services enable run.googleapis.com cloudbuild.googleapis.com storage.googleapis.com

# 1. 建立 Cloud Storage bucket，用來存放書本、筆記和課堂記錄
gcloud storage buckets create gs://$BUCKET --location=$REGION --uniform-bucket-level-access

# 2. 讓 Cloud Run 的 service account 可以讀寫這個 bucket
SA=$(gcloud projects describe $PROJECT --format='value(projectNumber)')-compute@developer.gserviceaccount.com
gcloud storage buckets add-iam-policy-binding gs://$BUCKET --member=serviceAccount:$SA --role=roles/storage.objectAdmin

# 3. 部署（在這個資料夾內執行）
gcloud run deploy ebook-classroom --source . --region $REGION \
  --allow-unauthenticated \
  --set-env-vars STORAGE=gcs,GCS_BUCKET=$BUCKET,TEACHER_PASSWORD=請改成你的密碼,APP_SECRET=$(openssl rand -hex 32) \
  --max-instances 1 --min-instances 1 \
  --session-affinity --timeout 3600 \
  --memory 1Gi --cpu 1
```

部署完成後，gcloud 會顯示網址，例如 `https://ebook-classroom-xxxxx.a.run.app`。

**為甚麼要設定 `--max-instances 1`？** 上課的即時狀態（誰在線、老師在哪一頁）保存在伺服器記憶體中，所以全部連線都要連到同一部伺服器。一部 1 vCPU 的 instance 已足夠同時應付十多班（每班 40 人）。`--min-instances 1` 可以避免第一位用戶要等伺服器啟動，`--timeout 3600` 讓 WebSocket 連線可以維持最長 1 小時；連線中斷後，程式會自動重新連線並補回最新狀態。

如果要用學校的網域，可以在 Cloud Run 設定 custom domain mapping。

## 環境變數

| 變數 | 說明 | 預設 |
|---|---|---|
| `TEACHER_PASSWORD` | 老師登入密碼 | `teacher123`（**一定要更改**） |
| `APP_SECRET` | 簽發登入憑證用的密鑰 | 由密碼推算 |
| `STORAGE` | `local` 或 `gcs` | `local` |
| `GCS_BUCKET` | Cloud Storage bucket 名稱 | — |
| `DATA_DIR` | 本機存放資料的資料夾 | `./data` |
| `MAX_UPLOAD_MB` | 上載檔案大小上限 | 300 |
| `MAX_STUDENTS` | 每班人數上限 | 60 |

## 程式結構

```
server/index.js      HTTP API、WebSocket 即時課堂、課堂記錄
server/storage.js    本機檔案或 Google Cloud Storage（不需要 SDK）
web/src/
  main.jsx           頁面路由
  Home.jsx           首頁（學生加入／老師登入）
  Library.jsx        書櫃、上載、課堂記錄
  lessons.jsx        老師上課、學生上課、課堂重溫
  Reader.jsx         閱讀器（雙頁、縮放、縮圖、目錄、工具列）
  ink.jsx            筆記圖層（筆跡、橡皮擦、雷射筆、Apple Pencil）
  docs/pdf.js        PDF 顯示（pdf.js，包括中文字型 CMap）
  docs/epub.js       EPUB 顯示（固定版面及流動版面）
scripts/build.mjs    esbuild 打包
```

### 設計重點

- **筆跡座標**以頁面的比例（0–1）儲存，所以在 27 吋螢幕上畫的圈，在學生的 iPad 上也會在同一位置。
- **流動版面 EPUB** 會在一個固定大小的虛擬頁面（640×900）內排版再縮放，所以每部裝置的頁數都一樣，老師說「第 12 頁」，每位學生看到的都是同一頁。
- 書本檔案只有老師，以及持有該課堂代碼的學生可以下載。

## 已知限制及下一步建議

- 只有一個共用的老師密碼。如果有多位老師，建議接駁 Google Workspace for Education 登入，讓每位老師有自己的書櫃。
- 課堂代碼是 6 位數字；如果學生要長期重溫，可考慮改為登入後才可存取。
- 流動版面 EPUB 的頁數，取決於每部裝置都有相同字型（iPad 和 Mac 都是蘋方），所以不同作業系統之間頁數可能有少許差異。
- 未有 QR Code 加入課堂、學生筆記雲端備份、匯出附筆記的 PDF；這些功能都可以在現有架構上加入。
- 出版社電子書如果有 DRM 加密，需要先向出版社取得沒有加密的檔案或授權。

> 學校使用 Google Workspace for Education 時，18 歲以下的學生帳戶可能需要學校的 Workspace 管理員在「API 控制項」內允許這個應用程式（`ebook-classroom.firebaseapp.com`），學生才能登入。
