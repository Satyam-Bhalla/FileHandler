# File Storage Service

A simple Node.js and TypeScript service for resumable chunk uploads and streamed downloads. PostgreSQL stores metadata and the local filesystem stores chunks and completed files.

For Ubuntu 24.04 deployment, see [README-LINUX.md](README-LINUX.md).

## Requirements

- Node.js 22 or newer
- npm
- PostgreSQL 16 or newer
- PowerShell for the end-to-end example below

Docker is not required.

## Local Setup

1. Install dependencies:

   ```powershell
   npm install
   ```

2. Install and start PostgreSQL:

- Download the Windows installer from [postgresql.org/download/windows](https://www.postgresql.org/download/windows/).
- During installation, keep port `5432` unless it is already in use.
- Remember the password you choose for the `postgres` administrator account. This is not the application password.
- Include **Command Line Tools** when selecting components. This installs `psql`.

PostgreSQL normally starts automatically as a Windows service. Check it from PowerShell:

```powershell
Get-Service -Name "*postgres*"
```

A running installation shows `Status` as `Running`. If it is stopped, open PowerShell as Administrator and run:

```powershell
Get-Service -Name "*postgres*" | Start-Service
```

If no service is listed, PostgreSQL is not installed as a Windows service. Rerun the installer and ensure **PostgreSQL Server** is selected.

3. Open `psql` and connect as the PostgreSQL administrator.

The easiest method is to open the Windows Start menu, search for **SQL Shell (psql)**, and open it. Press Enter to accept each default shown in brackets:

```text
Server [localhost]:
Database [postgres]:
Port [5432]:
Username [postgres]:
Password for user postgres:
```

Type the `postgres` password chosen during installation. The password is not displayed while you type. A successful connection ends at a prompt similar to:

```text
postgres=#
```

Alternatively, start `psql` directly from PowerShell. Adjust `16` if another PostgreSQL version is installed:

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -h localhost -p 5432 -U postgres -d postgres
```

If you do not know the installed version, locate `psql.exe` with:

```powershell
Get-ChildItem "C:\Program Files\PostgreSQL" -Filter psql.exe -Recurse
```

4. At the `postgres=#` prompt, create the application role and databases:

```sql
CREATE ROLE file_service WITH LOGIN PASSWORD 'password';
CREATE DATABASE file_service OWNER file_service;
CREATE DATABASE file_service_test OWNER file_service;
```

Use the same application password in `DATABASE_URL` and `TEST_DATABASE_URL`. For anything beyond local development, replace `password` with a strong password.

Confirm that the role and databases exist:

```text
\du
\l
```

Exit `psql` with:

```text
\q
```

Verify that the application role can connect. PowerShell will prompt for the `file_service` password:

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -h localhost -p 5432 -U file_service -d file_service -c "SELECT current_database(), current_user;"
```

If the connection is refused, confirm that the PostgreSQL service is running. If authentication fails, check the username and password used in the command.

5. Create the local environment file:

   ```powershell
   Copy-Item .env.example .env
   ```

6. Review `.env`. At minimum, set the correct database credentials and replace `SIGNING_SECRET` with a long random value:

   ```dotenv
   PORT=3000
   LOG_LEVEL=INFO
   DATABASE_URL=postgres://file_service:password@localhost:5432/file_service
   CHUNK_SIZE=5242880
   MAX_FILE_SIZE=5368709120
   UPLOAD_EXPIRATION_SECONDS=86400
   SIGNED_URL_EXPIRATION_SECONDS=900
   SIGNING_SECRET=replace-with-a-long-random-secret
   UPLOAD_ROOT=storage-data
   CLEANUP_INTERVAL_SECONDS=3600
   ```

7. Build and apply the database migrations:

   ```powershell
   npm run build
   npm run db:migrate
   ```

8. Start the compiled service:

   ```powershell
   npm start
   ```

   The API is available at `http://localhost:3000/api`.

For development with automatic restarts, use `npm run dev` after migrations have been applied.

## Automated Tests

Run type checking, all tests, and the production build:

```powershell
npm run typecheck
npm test -- --runInBand
npm run build
```

The API integration tests use in-memory adapters and do not require PostgreSQL.

To test the real PostgreSQL migrations, create a separate empty test database and set `TEST_DATABASE_URL` for the command:

```powershell
$env:TEST_DATABASE_URL = "postgres://file_service:password@localhost:5432/file_service_test"
npm test -- --runInBand src/tests/database.integration.test.ts
Remove-Item Env:TEST_DATABASE_URL
```

Do not point `TEST_DATABASE_URL` at a database containing data you need.

## DigitalOcean Deployment

Production deployment targets a DigitalOcean Ubuntu 24.04 Droplet over plain HTTP. Complete the one-time server, PostgreSQL, PM2, Nginx, firewall, and deploy-key setup in [README-LINUX.md](README-LINUX.md).

The workflow at [.github/workflows/deploy.yml](.github/workflows/deploy.yml) runs automatically on pushes to `main` and can also be started manually from GitHub Actions. It runs type checking and tests, builds the application, uploads compiled files, applies migrations, reloads PM2, and checks the service.

Create these repository secrets under **GitHub > Settings > Secrets and variables > Actions**:

| Secret                    | Value                                         |
| ------------------------- | --------------------------------------------- |
| `DROPLET_HOST`            | DigitalOcean Droplet Reserved IPv4 address    |
| `DROPLET_USER`            | Existing Ubuntu passwordless-sudo username    |
| `DROPLET_SSH_PRIVATE_KEY` | Private SSH key dedicated to GitHub Actions   |
| `DROPLET_KNOWN_HOSTS`     | Verified `ssh-keyscan -H <droplet-ip>` output |

The production `.env`, PostgreSQL credentials, signing secret, and uploaded files remain on the Droplet and are not stored in the workflow. The public API base URL is `http://<droplet-ip>`; ports `3000` and `5432` must remain private.

## End-to-End Test

Keep the service running in one terminal. In a second PowerShell terminal, run the following from the project directory. It creates a file larger than the default 5 MiB chunk size, uploads every chunk, completes the upload, downloads the file, tests a byte range, and compares SHA-256 hashes.

```powershell
$ErrorActionPreference = "Stop"
$BaseUrl = "http://localhost:3000"
$SourcePath = Join-Path $PWD "e2e-source.txt"
$DownloadPath = Join-Path $PWD "e2e-download.txt"
$RangePath = Join-Path $PWD "e2e-range.txt"

function Get-BytesSha256([byte[]]$Bytes) {
  $sha256 = [System.Security.Cryptography.SHA256]::Create()
  try {
    return ([System.BitConverter]::ToString($sha256.ComputeHash($Bytes))).Replace("-", "").ToLowerInvariant()
  }
  finally {
    $sha256.Dispose()
  }
}

function Resolve-ApiUrl([string]$Url) {
  if ($Url.StartsWith("http://")) {
    return $Url
  }
  return "$BaseUrl$Url"
}

# About 6.1 MiB, producing two chunks with the default configuration.
[System.IO.File]::WriteAllText(
  $SourcePath,
  ("0123456789abcdef" * 400000),
  [System.Text.Encoding]::ASCII
)

$sourceFile = Get-Item $SourcePath
$createBody = @{
  fileName = $sourceFile.Name
  fileSize = $sourceFile.Length
  mimeType = "text/plain"
} | ConvertTo-Json

$upload = Invoke-RestMethod `
  -Method Post `
  -Uri "$BaseUrl/api/uploads" `
  -ContentType "application/json" `
  -Body $createBody

Write-Host "Created upload $($upload.uploadId) with $($upload.totalChunks) chunks"

$chunkNumbers = [int[]](0..($upload.totalChunks - 1))
$signedUrls = Invoke-RestMethod `
  -Method Post `
  -Uri "$BaseUrl/api/uploads/$($upload.uploadId)/signed-urls" `
  -ContentType "application/json" `
  -Body (@{ chunkNumbers = $chunkNumbers } | ConvertTo-Json)

$sourceStream = [System.IO.File]::OpenRead($SourcePath)
try {
  foreach ($entry in ($signedUrls.urls | Sort-Object chunkNumber)) {
    $start = [int64]$entry.chunkNumber * [int64]$upload.chunkSize
    $length = [int][Math]::Min(
      [int64]$upload.chunkSize,
      $sourceStream.Length - $start
    )
    $chunk = New-Object byte[] $length
    $sourceStream.Position = $start
    $bytesRead = $sourceStream.Read($chunk, 0, $length)

    if ($bytesRead -ne $length) {
      throw "Expected $length bytes but read $bytesRead bytes."
    }

    Invoke-RestMethod `
      -Method Put `
      -Uri (Resolve-ApiUrl $entry.url) `
      -ContentType "application/octet-stream" `
      -Headers @{ "x-chunk-hash" = (Get-BytesSha256 $chunk) } `
      -Body $chunk | Out-Null

    Write-Host "Uploaded chunk $($entry.chunkNumber)"
  }
}
finally {
  $sourceStream.Dispose()
}

$status = Invoke-RestMethod `
  -Method Get `
  -Uri "$BaseUrl/api/uploads/$($upload.uploadId)"

Write-Host "Status: $($status.status), uploaded chunks: $($status.uploadedChunks)"

$sourceHash = (Get-FileHash $SourcePath -Algorithm SHA256).Hash.ToLowerInvariant()
$completion = Invoke-RestMethod `
  -Method Post `
  -Uri "$BaseUrl/api/uploads/$($upload.uploadId)/complete" `
  -ContentType "application/json" `
  -Body (@{ fileHash = $sourceHash } | ConvertTo-Json)

Write-Host "Completion status: $($completion.status)"

$downloadAccess = Invoke-RestMethod `
  -Method Get `
  -Uri "$BaseUrl/api/uploads/$($upload.uploadId)/download-url"
$downloadUrl = Resolve-ApiUrl $downloadAccess.url

$downloadResponse = Invoke-WebRequest `
  -Method Get `
  -Uri $downloadUrl `
  -OutFile $DownloadPath `
  -PassThru

$downloadHash = (Get-FileHash $DownloadPath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($sourceHash -ne $downloadHash) {
  throw "Downloaded file hash does not match the source file."
}

Invoke-WebRequest `
  -Method Get `
  -Uri $downloadUrl `
  -Headers @{ Range = "bytes=2-5" } `
  -OutFile $RangePath | Out-Null

$rangeText = [System.Text.Encoding]::UTF8.GetString(
  [System.IO.File]::ReadAllBytes($RangePath)
)
if ($rangeText -ne "2345") {
  throw "Unexpected range response: $rangeText"
}

Write-Host "End-to-end test passed"
Write-Host "ETag: $($downloadResponse.Headers.ETag)"
Write-Host "SHA-256: $downloadHash"
```

Remove the generated test files when finished:

```powershell
Remove-Item e2e-source.txt, e2e-download.txt, e2e-range.txt -ErrorAction SilentlyContinue
```

## API Flow

| Method   | Endpoint                                       | Purpose                          |
| -------- | ---------------------------------------------- | -------------------------------- |
| `POST`   | `/api/uploads`                                 | Create an upload session         |
| `POST`   | `/api/uploads/{uploadId}/signed-urls`          | Create signed chunk URLs         |
| `PUT`    | `/api/uploads/{uploadId}/chunks/{chunkNumber}` | Upload a raw binary chunk        |
| `GET`    | `/api/uploads/{uploadId}`                      | Get upload progress              |
| `POST`   | `/api/uploads/{uploadId}/complete`             | Merge and verify all chunks      |
| `DELETE` | `/api/uploads/{uploadId}`                      | Cancel an active upload          |
| `GET`    | `/api/uploads/{uploadId}/download-url`         | Create a signed download URL     |
| `GET`    | `/api/download/{uploadId}`                     | Stream a complete or ranged file |

## Storage

Temporary chunks and completed files are written below `UPLOAD_ROOT`:

```text
storage-data/
|-- temp/
|   `-- {uploadId}/
|       `-- chunk_0
`-- completed/
    `-- {storedFileName}
```

The cleanup scheduler expires inactive uploads and removes temporary data for expired or cancelled uploads.
