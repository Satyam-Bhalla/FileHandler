# File Storage Service

## Technical Design Document

**Version:** 1.0  
**Author:** Satyam Bhalla  
**Status:** Design Phase

---

## 1. Technical Overview

The File Storage Service is a Node.js and Express.js REST service for chunked, resumable file uploads and streamed downloads. PostgreSQL stores upload and chunk metadata while binary data is stored on the server's local filesystem.

The application, PostgreSQL, temporary chunks, and completed files run on one Ubuntu 24.04 server. Filesystem operations remain isolated in `LocalStorageProvider` so controllers and business rules never construct or access paths directly.

### Core Technical Constraints

- Never load a complete large file into application memory.
- Use streams for chunk merging and downloads.
- Access binary data only through `LocalStorageProvider`.
- Access PostgreSQL only through repositories.
- Keep business logic independent of Express and Sequelize.
- Verify every chunk and completed file with SHA-256.
- Protect uploads and downloads with expiring HMAC-signed URLs.
- Treat the database as the source of truth for upload state and metadata.

---

## 2. Technology Stack

| Component             | Technology         |
| --------------------- | ------------------ |
| Runtime               | Node.js            |
| Language              | TypeScript         |
| Web framework         | Express.js         |
| Database              | PostgreSQL         |
| ORM                   | Sequelize          |
| Validation            | Zod                |
| Testing               | Jest and Supertest |
| Local storage         | Ubuntu filesystem  |
| Identifier generation | UUID v7            |
| Configuration         | dotenv             |
| Process management    | PM2                |
| Reverse proxy         | Nginx              |

### Production Dependencies

```text
express
sequelize
pg
umzug
zod
dotenv
uuid
```

### Development Dependencies

```text
typescript
tsx
jest
ts-jest
supertest
eslint
prettier
pm2
@types/node
@types/express
@types/jest
@types/supertest
```

### Node.js Standard Modules

| Module             | Use                                 |
| ------------------ | ----------------------------------- |
| `node:fs/promises` | File and directory operations       |
| `node:stream`      | Upload merge and download pipelines |
| `node:path`        | Cross-platform path handling        |
| `node:crypto`      | SHA-256 hashing and HMAC signing    |
| `node:events`      | Future event-driven components      |
| `node:os`          | Future host information             |

Third-party dependencies should be added only where the standard library or existing packages do not provide a suitable solution.

---

## 3. Architecture

### 3.1 Layered Design

```text
Routes
  |
  v
Controllers
  |
  v
Services -------------------+
  |                         |
  v                         v
Repositories          Local Storage
  |                         |
  v                         v
PostgreSQL             Ubuntu Filesystem
```

Dependencies flow downward. Reverse dependencies are not allowed.

### 3.2 Layer Responsibilities

| Layer                  | Responsibilities                                            | Must Not Do                                         |
| ---------------------- | ----------------------------------------------------------- | --------------------------------------------------- |
| Routes                 | Register endpoints and middleware; forward requests         | Implement business logic                            |
| Controllers            | Read validated inputs, call services, map results to HTTP   | Query databases, access storage, hash files         |
| Services               | Enforce lifecycle rules and coordinate repositories/storage | Depend on Express or construct HTTP responses       |
| Repositories           | Read and persist metadata and execute transactions          | Access files, sign URLs, throw HTTP-specific errors |
| Local storage provider | Save, merge, stream, inspect, and delete binary data        | Apply upload business rules or update metadata      |
| Validators             | Validate body, params, query, and headers with Zod          | Query repositories or enforce lifecycle rules       |
| Middleware             | Request IDs, logging, signature validation, error handling  | Implement upload workflows                          |
| Jobs                   | Expire and clean up upload data outside HTTP requests       | Depend on controllers or routes                     |
| Logger                 | Centralized structured and correlated logging               | Contain domain behavior                             |
| Config                 | Load and validate environment configuration                 | Allow direct `process.env` access elsewhere         |

### 3.3 Proposed Folder Structure

```text
src/
|-- app.ts
|-- server.ts
|-- config/
|-- routes/
|-- controllers/
|-- services/
|-- repositories/
|-- middleware/
|-- validators/
|-- storage/
|   |-- storage-provider.interface.ts
|   `-- local-storage.provider.ts
|-- database/
|-- jobs/
|-- logger/
|-- shared/
|-- tests/
`-- types/
```

### 3.4 Naming Conventions

```text
UploadController
DownloadController
UploadService
DownloadService
HashService
SignedUrlService
UploadRepository
UploadChunkRepository
UploadValidator
DownloadValidator
StorageProvider
LocalStorageProvider
CleanupExpiredUploadsJob
CleanupTempFilesJob
```

Each source file should have one primary responsibility. Dependencies should be explicit and storage/repository interfaces should be mockable.

---

### TypeScript Standards

- All application and test source files use TypeScript (`.ts`).
- Enable strict type checking in `tsconfig.json`, including `strict`, `noUncheckedIndexedAccess`, and `exactOptionalPropertyTypes`.
- Define request, service, repository, and storage contracts with explicit types; avoid `any`.
- Use `unknown` for untrusted input and narrow it through Zod or type guards.
- Use `import type` for type-only imports.
- Keep Express types in controllers and middleware; business services must use framework-independent types.
- Compile source from `src/` to JavaScript in `dist/` with `npm run build` before production startup.
- Use `tsx` for local development and `ts-jest` for TypeScript test execution.
- Run `tsc --noEmit` as part of validation before tests and deployment.

Production runs compiled JavaScript from `dist/server.js`; it does not execute TypeScript source directly.

---

## 4. Configuration

Application code must consume a validated configuration object rather than reading `process.env` directly.

Expected settings include:

```text
NODE_ENV
PORT
DATABASE_URL
UPLOAD_ROOT
MAX_FILE_SIZE
CHUNK_SIZE
UPLOAD_EXPIRATION_SECONDS
SIGNED_URL_EXPIRATION_SECONDS
SIGNING_SECRET
LOG_LEVEL
```

The signing secret must be supplied through the deployment environment and must never be committed to source control.

---

## 5. Data Model

PostgreSQL stores metadata only. Binary chunks and completed files remain under the configured local storage root.

### 5.1 Relationship

```text
uploads (1) -------- (*) upload_chunks
```

### 5.2 `uploads`

| Column               | Type        | Constraints | Description                              |
| -------------------- | ----------- | ----------- | ---------------------------------------- |
| `id`                 | UUID v7     | Primary key | Upload session identifier                |
| `original_file_name` | VARCHAR     | Not null    | Client-provided file name                |
| `stored_file_name`   | VARCHAR     | Not null    | Collision-safe internal name             |
| `mime_type`          | VARCHAR     | Not null    | Media type                               |
| `file_size`          | BIGINT      | Not null    | Total bytes expected                     |
| `chunk_size`         | INTEGER     | Not null    | Configured bytes per normal chunk        |
| `total_chunks`       | INTEGER     | Not null    | Number of chunks expected                |
| `uploaded_chunks`    | INTEGER     | Default 0   | Number of verified chunks received       |
| `file_hash`          | VARCHAR(64) | Nullable    | Final SHA-256 hash                       |
| `status`             | VARCHAR     | Not null    | Current upload state                     |
| `storage_key`        | VARCHAR     | Nullable    | Storage-root-relative completed file key |
| `last_activity_at`   | TIMESTAMP   | Not null    | Last successful upload activity          |
| `expires_at`         | TIMESTAMP   | Not null    | Inactivity expiration time               |
| `completed_at`       | TIMESTAMP   | Nullable    | Successful completion time               |
| `created_at`         | TIMESTAMP   | Not null    | Creation time                            |
| `updated_at`         | TIMESTAMP   | Not null    | Last update time                         |

### 5.3 `upload_chunks`

| Column         | Type        | Constraints | Description             |
| -------------- | ----------- | ----------- | ----------------------- |
| `id`           | UUID        | Primary key | Chunk record identifier |
| `upload_id`    | UUID        | Foreign key | Parent upload           |
| `chunk_number` | INTEGER     | Not null    | Zero-based position     |
| `chunk_hash`   | VARCHAR(64) | Not null    | Verified SHA-256 value  |
| `chunk_size`   | INTEGER     | Not null    | Actual bytes received   |
| `uploaded_at`  | TIMESTAMP   | Not null    | Successful upload time  |

Constraints:

- `upload_chunks.upload_id` references `uploads.id`.
- Deleting an upload cascades to its chunk records.
- `UNIQUE(upload_id, chunk_number)` prevents duplicate chunk records.

Recommended indexes:

- `uploads(status)`
- `uploads(last_activity_at)`
- `upload_chunks(upload_id)`
- Unique index on `upload_chunks(upload_id, chunk_number)`

### 5.4 Filesystem Layout

Chunk paths are derived from the upload ID and chunk number rather than stored in PostgreSQL.

```text
temp/
`-- {uploadId}/
    |-- chunk_0
    |-- chunk_1
    `-- chunk_2

completed/
`-- {storedFileName}
```

All resolved local paths must remain inside configured storage roots. Client-supplied file names must never be used directly as filesystem paths.

---

## 6. Upload State Machine

### 6.1 States

| State       | Meaning                                                      |
| ----------- | ------------------------------------------------------------ |
| `CREATED`   | Session exists; no chunks received                           |
| `UPLOADING` | One or more valid chunks received                            |
| `VERIFYING` | Completion requested; merge and final validation in progress |
| `COMPLETED` | File verified and available for download                     |
| `FAILED`    | Completion or storage operation failed                       |
| `CANCELLED` | Client cancelled the upload                                  |
| `EXPIRED`   | Upload exceeded inactivity timeout                           |

### 6.2 Allowed Transitions

```text
CREATED   -> UPLOADING
CREATED   -> CANCELLED
CREATED   -> EXPIRED
UPLOADING -> VERIFYING
UPLOADING -> CANCELLED
UPLOADING -> EXPIRED
VERIFYING -> COMPLETED
VERIFYING -> FAILED
```

`COMPLETED`, `FAILED`, `CANCELLED`, and `EXPIRED` are terminal.

### 6.3 Rules

- Chunks are accepted only in `CREATED` or `UPLOADING`.
- The first successful chunk changes `CREATED` to `UPLOADING`.
- Completion requires every expected chunk.
- Completion is explicit; receiving the last chunk does not trigger it.
- A failed chunk does not change upload state.
- Every successful chunk increments progress and updates `last_activity_at`.
- Only `UploadService` changes upload state.
- Downloads require `COMPLETED` status.

State changes and corresponding metadata updates should be committed atomically where consistency depends on both.

---

## 7. Local Storage Provider

Services depend on a framework-independent TypeScript contract:

```ts
import type { Readable } from "node:stream";

interface ByteRange {
  start: number;
  end: number;
}

interface StorageProvider {
  saveChunk(
    uploadId: string,
    chunkNumber: number,
    source: Readable,
  ): Promise<void>;
  createChunkReadStream(
    uploadId: string,
    chunkNumber: number,
  ): Promise<Readable>;
  mergeChunks(
    uploadId: string,
    totalChunks: number,
    storageKey: string,
  ): Promise<void>;
  deleteChunk(uploadId: string, chunkNumber: number): Promise<void>;
  deleteUploadChunks(uploadId: string): Promise<void>;
  deleteFile(storageKey: string): Promise<void>;
  createFileReadStream(
    storageKey: string,
    range?: ByteRange,
  ): Promise<Readable>;
  fileExists(storageKey: string): Promise<boolean>;
}
```

`LocalStorageProvider implements StorageProvider` and is the only deployed implementation. It is also the only component allowed to use Node.js filesystem APIs. It is responsible for:

- Saving chunk streams under `temp/{uploadId}/chunk_{chunkNumber}`.
- Opening chunk read streams.
- Merging chunks in numerical order into the completed directory.
- Opening full-file and byte-range read streams.
- Checking whether a file exists.
- Deleting chunks, temporary upload directories, and completed files.

All paths must be resolved beneath `UPLOAD_ROOT` and checked before use. The provider accepts generated upload IDs, chunk numbers, and persisted storage keys; it must never use a client-provided filename as a path. It contains no upload-state or database logic.

---

## 8. Upload Processing

### 8.1 Create Session

1. Validate file name, size, and media type.
2. Enforce the configured maximum file size.
3. Calculate `totalChunks = ceil(fileSize / chunkSize)`.
4. Generate a UUID v7 upload ID and collision-safe stored file name.
5. Persist the upload with `CREATED` status and expiration metadata.
6. Return the upload ID, chunk size, total chunks, and status.

### 8.2 Upload Chunk

1. Validate the signature and expiration before reading the body.
2. Load the upload and confirm its state accepts chunks.
3. Validate that the zero-based chunk number is in range.
4. Reject an existing chunk record.
5. Stream the request body to temporary storage while computing SHA-256.
6. Validate actual size: normal chunks equal `chunk_size`; the final chunk matches the remaining bytes.
7. Compare the computed hash with `x-chunk-hash` using a timing-safe comparison.
8. On mismatch or write failure, delete the temporary chunk and do not create metadata.
9. Persist chunk metadata and update upload progress/activity.

The database uniqueness constraint is the final safeguard against concurrent duplicate uploads.

### 8.3 Complete Upload

1. Lock or otherwise serialize completion for the upload.
2. Confirm the state is `UPLOADING` and all expected chunks are recorded.
3. Transition to `VERIFYING`.
4. Merge chunks in ascending chunk-number order using streams.
5. Compute SHA-256 while reading the assembled file.
6. Compare the computed hash with the client-provided final hash.
7. On success, set `storage_key`, `file_hash`, `completed_at`, and `COMPLETED`.
8. Delete temporary chunks and their metadata after the completed file is durable.
9. On verification or storage failure, mark the upload `FAILED` and retain sufficient logs for diagnosis.

---

## 9. Download Processing

1. Load upload metadata and require `COMPLETED` status.
2. Generate a signed, expiring download URL.
3. Validate the signature and expiration at the download endpoint.
4. Resolve the file through its persisted `storage_key`.
5. Stream the complete file or a valid requested byte range.

### Response Headers

```http
Content-Type: {mimeType}
Content-Length: {selectedByteCount}
Content-Disposition: attachment; filename="{safeOriginalFileName}"
ETag: "{fileHash}"
Last-Modified: {completedAt}
Accept-Ranges: bytes
```

For a valid range request, return `206 Partial Content` and include:

```http
Content-Range: bytes {start}-{end}/{fileSize}
```

Return `416 Range Not Satisfiable` for an invalid or unsatisfiable range. If `If-None-Match` matches the current ETag and no range response is required, return `304 Not Modified` without a body.

---

## 10. Signed URL Design

Signed access applies to chunk uploads and file downloads.

### Upload URL

```text
/api/uploads/{uploadId}/chunks/{chunkNumber}?expires={unixTimestamp}&signature={hmac}
```

### Download URL

```text
/api/download/{uploadId}?expires={unixTimestamp}&signature={hmac}
```

The signature is generated with HMAC and `SIGNING_SECRET`. The signed payload must bind the operation, resource identifier, chunk number when applicable, and expiration. Validation must:

- Reject expired timestamps.
- Reconstruct the same canonical payload.
- Compare signatures with `crypto.timingSafeEqual`.
- Run before local filesystem access.
- Confirm that the referenced upload exists and permits the operation.

Signed URL lifetime is configurable. Expired clients request a new URL.

---

## 11. REST API

Base path: `/api`

### 11.1 Create Upload Session

```http
POST /api/uploads
Content-Type: application/json
```

Request:

```json
{
  "fileName": "sample.pdf",
  "fileSize": 10485760,
  "mimeType": "application/pdf"
}
```

Response: `201 Created`

```json
{
  "uploadId": "uuid-v7",
  "chunkSize": 5242880,
  "totalChunks": 2,
  "status": "CREATED"
}
```

### 11.2 Generate Signed Upload URLs

```http
POST /api/uploads/{uploadId}/signed-urls
Content-Type: application/json
```

Request:

```json
{
  "chunkNumbers": [0, 1]
}
```

Response: `200 OK`

```json
{
  "urls": [
    {
      "chunkNumber": 0,
      "url": "https://example.com/api/uploads/{uploadId}/chunks/0?expires=...&signature=..."
    },
    {
      "chunkNumber": 1,
      "url": "https://example.com/api/uploads/{uploadId}/chunks/1?expires=...&signature=..."
    }
  ]
}
```

### 11.3 Upload Chunk

```http
PUT /api/uploads/{uploadId}/chunks/{chunkNumber}?expires={unixTimestamp}&signature={hmac}
Content-Type: application/octet-stream
x-chunk-hash: {64-character-sha256}
```

Request body: raw binary chunk data.

Response: `200 OK`

```json
{
  "message": "Chunk uploaded successfully"
}
```

### 11.4 Get Upload Status

```http
GET /api/uploads/{uploadId}
```

Response: `200 OK`

```json
{
  "uploadId": "uuid-v7",
  "status": "UPLOADING",
  "uploadedChunks": 5,
  "totalChunks": 10
}
```

The implementation may include uploaded chunk numbers to make resume behavior explicit.

### 11.5 Complete Upload

```http
POST /api/uploads/{uploadId}/complete
Content-Type: application/json
```

Request:

```json
{
  "fileHash": "64-character-sha256"
}
```

Response: `200 OK`

```json
{
  "status": "COMPLETED",
  "message": "Upload completed successfully"
}
```

### 11.6 Cancel Upload

```http
DELETE /api/uploads/{uploadId}
```

Response: `200 OK`

```json
{
  "status": "CANCELLED"
}
```

### 11.7 Generate Download URL

```http
GET /api/uploads/{uploadId}/download-url
```

Response: `200 OK`

```json
{
  "url": "https://example.com/api/download/{uploadId}?expires=...&signature=..."
}
```

### 11.8 Download File

```http
GET /api/download/{uploadId}?expires={unixTimestamp}&signature={hmac}
If-None-Match: "{fileHash}"
Range: bytes={start}-{end}
```

Responses:

| Status                      | Meaning              |
| --------------------------- | -------------------- |
| `200 OK`                    | Complete file stream |
| `206 Partial Content`       | Requested byte range |
| `304 Not Modified`          | ETag matched         |
| `416 Range Not Satisfiable` | Invalid range        |

---

## 12. Validation

Zod validates HTTP-facing inputs before controllers invoke services.

### Request Validation

- Body shape and required fields.
- UUID route parameters.
- Positive file size within configured limits.
- Allowed media type when restrictions are configured.
- Zero-based chunk number within integer bounds.
- SHA-256 values as 64 hexadecimal characters.
- Expiration and signature input format.

### Service Validation

Services enforce rules requiring state or persisted data, including:

- Upload existence and current state.
- Chunk range and expected size.
- Duplicate chunk detection.
- Completeness before merge.
- Download eligibility.
- Hash and signature verification.

---

## 13. Error Handling

All errors use a consistent response envelope:

```json
{
  "success": false,
  "error": {
    "code": "UPLOAD_NOT_FOUND",
    "message": "Upload does not exist."
  }
}
```

| Code                    | Suggested HTTP Status | Meaning                                |
| ----------------------- | --------------------- | -------------------------------------- |
| `VALIDATION_FAILED`     | `400`                 | Invalid request input                  |
| `INVALID_SIGNATURE`     | `403`                 | Signature verification failed          |
| `SIGNATURE_EXPIRED`     | `403`                 | Signed access expired                  |
| `UPLOAD_NOT_FOUND`      | `404`                 | Upload metadata not found              |
| `FILE_NOT_FOUND`        | `404`                 | Completed binary not found             |
| `INVALID_UPLOAD_STATE`  | `409`                 | Operation not allowed in current state |
| `CHUNK_ALREADY_EXISTS`  | `409`                 | Chunk was already recorded             |
| `CHUNK_HASH_MISMATCH`   | `422`                 | Chunk failed integrity validation      |
| `FILE_HASH_MISMATCH`    | `422`                 | Completed file failed validation       |
| `INTERNAL_SERVER_ERROR` | `500`                 | Unexpected server failure              |

Repositories should return domain-neutral failures. Services translate expected domain failures into application errors, and the global error middleware maps them to HTTP responses. Unexpected error details must not be exposed to clients.

---

## 14. Middleware

### Request ID

- Generate or accept a valid correlation identifier.
- Attach it to request context and response headers.
- Include it in all request-scoped logs.

### Request Logger

- Log method, path, status, request ID, and elapsed time.
- Avoid logging binary request bodies, secrets, or signatures.

### Signature Validation

- Validate expiration and HMAC for signed upload/download requests.
- Reject invalid access before the controller performs file operations.

### Global Error Handler

- Convert application errors to the standard envelope.
- Log unexpected exceptions with request context.
- Return `INTERNAL_SERVER_ERROR` without stack traces in production.

---

## 15. Logging

A custom `LoggerService` supports `DEBUG`, `INFO`, `WARN`, and `ERROR` levels. Components depend on the logger abstraction and do not call `console.log` directly.

Each entry should include:

- ISO 8601 timestamp.
- Log level.
- Request ID when available.
- Component name.
- Event message and structured context.

Example:

```text
2026-07-31T15:42:10.214Z INFO [RequestId: 2f3e7c] UploadService - Upload completed successfully
```

Log incoming requests, outgoing responses, validation failures, signature failures, upload state changes, downloads, jobs, storage failures, and unhandled exceptions. The design should allow future JSON, file, or external collector output without changing callers.

---

## 16. Background Jobs

### Cleanup Expired Uploads

1. Query `CREATED` and `UPLOADING` records past their inactivity threshold.
2. Transition eligible records to `EXPIRED`.
3. Delete their temporary chunks through `LocalStorageProvider`.
4. Remove associated chunk metadata.
5. Log outcomes and continue safely after an individual failure.

### Cleanup Cancelled Uploads

- Delete temporary binary data for `CANCELLED` uploads.
- Remove chunk metadata.
- Keep upload metadata when needed for audit or status reporting.

Jobs are independent of HTTP and should be idempotent so retries do not corrupt state.

---

## 17. Security Controls

- Use HMAC signatures with a secret supplied through the environment.
- Bind signatures to operation, resource, optional chunk, and expiration.
- Compare hashes and signatures with timing-safe operations.
- Validate signatures before accessing storage.
- Verify SHA-256 for every chunk and final file.
- Enforce maximum file size, expected chunk size, and chunk range.
- Resolve local paths against controlled roots and reject traversal.
- Generate internal stored names rather than trusting original names.
- Use `Content-Disposition` with a safely encoded file name.
- Never expose storage paths or detailed internal errors.
- Exclude binary bodies, secrets, and signed query values from logs.
- Restrict downloads to `COMPLETED` uploads.

Authentication, authorization, rate limiting, and CORS are deferred but can be added as middleware without changing core services.

---

## 18. Testing Strategy

### Unit Tests

- Upload lifecycle and state transition rules.
- Chunk size and hash validation.
- Final merge and hash validation.
- Signed URL creation, tampering, and expiration.
- Range parsing and ETag behavior.
- Repository queries and constraints.
- Local storage save, merge, stream, and cleanup behavior.
- Zod schemas, logger formatting, and utility functions.

### Integration Tests

- Create an upload session.
- Generate signed chunk URLs.
- Upload valid, invalid, and duplicate chunks.
- Resume an interrupted upload.
- Reject completion with missing chunks.
- Complete and download a valid file.
- Reject an invalid final hash.
- Reject invalid and expired signatures.
- Cancel and expire uploads.
- Return ETag, last-modified, full-stream, and range responses.
- Handle database, missing-file, and storage failures.

### Coverage Goals

| Area                           | Goal |
| ------------------------------ | ---- |
| Services                       | 90%+ |
| Repositories                   | 80%+ |
| Validators                     | 100% |
| API endpoints                  | 100% |
| Critical upload/download paths | 100% |

Use temporary directories and an isolated test database for integration tests. Tests must clean up created binary and metadata records.

---

## 19. Deployment

### Target Environment

| Component       | Technology                        |
| --------------- | --------------------------------- |
| Host            | Single Ubuntu Server 24.04 LTS    |
| Runtime         | Node.js 24 LTS                    |
| Process manager | PM2                               |
| Reverse proxy   | Nginx                             |
| TLS             | Let's Encrypt/Certbot             |
| Database        | PostgreSQL 16                     |
| File storage    | Local filesystem on the same host |

### 19.1 Install System Packages

Run as a sudo-enabled user:

```bash
sudo apt update
sudo apt upgrade -y
sudo apt install -y curl git build-essential nginx postgresql postgresql-contrib ufw certbot python3-certbot-nginx

curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install -g pm2

node --version
npm --version
psql --version
nginx -v
pm2 --version
```

Ubuntu 24.04 provides PostgreSQL 16 through its standard repositories.

### 19.2 Create the Database

Open PostgreSQL:

```bash
sudo -u postgres psql
```

Create the application role and database, replacing the example password:

```sql
CREATE ROLE file_service WITH LOGIN PASSWORD 'replace-with-a-strong-password';
CREATE DATABASE file_service OWNER file_service;
\q
```

Use the same credentials in `DATABASE_URL` and keep the `.env` file readable only by the application user.

### 19.3 Create the Application User and Storage Directories

```bash
sudo adduser --system --group --home /var/www/file-service file-service
sudo mkdir -p /var/lib/file-service/temp /var/lib/file-service/completed
sudo chown -R file-service:file-service /var/www/file-service /var/lib/file-service
sudo chmod 750 /var/www/file-service /var/lib/file-service
```

Set `UPLOAD_ROOT=/var/lib/file-service` in the production environment.

### 19.4 Deploy and Start the Application

```bash
sudo -u file-service -H git clone <repository-url> /var/www/file-service
cd /var/www/file-service

sudo -u file-service -H npm ci
sudo -u file-service -H cp .env.example .env
sudo chmod 600 .env
sudoedit /var/www/file-service/.env

sudo -u file-service -H npm run build
sudo -u file-service -H npm run db:migrate
sudo -u file-service -H pm2 start dist/server.js --name file-service
sudo -u file-service -H pm2 save
sudo env PATH=$PATH:/usr/bin pm2 startup systemd -u file-service --hp /var/www/file-service
sudo systemctl enable pm2-file-service
```

Configure at least `NODE_ENV=production`, `PORT=3000`, `DATABASE_URL`, `UPLOAD_ROOT`, and a strong `SIGNING_SECRET` in `.env`.

### 19.5 Configure Nginx

Create `/etc/nginx/sites-available/file-service`:

```nginx
server {
    listen 80;
  server_name files.example.com;

  client_max_body_size 6m;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
    proxy_request_buffering off;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    proxy_connect_timeout 60s;
    proxy_read_timeout 300s;
    proxy_send_timeout 300s;
    }
}
```

Set `client_max_body_size` slightly above the configured application chunk size. Enable and validate the site:

```bash
sudo ln -s /etc/nginx/sites-available/file-service /etc/nginx/sites-enabled/file-service
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl enable --now nginx postgresql
sudo systemctl reload nginx
```

### 19.6 Configure Firewall and TLS

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw --force enable

sudo certbot --nginx -d files.example.com
```

TLS requires a domain whose DNS record points to this server. Without a domain, serve HTTP only on a trusted network until TLS can be configured. Do not expose application port `3000` or PostgreSQL port `5432` through the firewall.

### 19.7 Update the Application

```bash
cd /var/www/file-service
sudo -u file-service -H git pull --ff-only
sudo -u file-service -H npm ci
sudo -u file-service -H npm run build
sudo -u file-service -H npm run db:migrate
sudo -u file-service -H pm2 reload file-service
```

Monitor free disk space because temporary chunks and completed files share the server's local disk. Back up PostgreSQL and `/var/lib/file-service` together so metadata and binary files represent the same recovery point.

---

## 20. Future Technical Enhancements

- Add authentication, authorization, rate limiting, and CORS.
- Introduce queue-backed verification and processing.
- Add file retention, versioning, and lifecycle policies.
- Add JSON logging and external observability integration.
- Automate single-server deployment and backups.
- Add storage health checks and operational metrics.
