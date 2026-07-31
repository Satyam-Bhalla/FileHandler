# File Storage Service

## Business Requirements Document

**Version:** 1.0  
**Author:** Satyam Bhalla  
**Status:** Design Phase

---

## 1. Executive Summary

The File Storage Service is a production system for secure, reliable upload and download of large files. It supports chunked transfers, resumable uploads, signed access, file integrity verification, and metadata management.

The service will run on a single Ubuntu 24.04 server. The application, PostgreSQL database, and file storage will share that server, with uploaded binary data stored on its local file system.

The project prioritizes sound architecture, reliability, security, and maintainability over a broad feature set.

---

## 2. Business Objectives

The service will:

- Support files larger than the application's available memory.
- Allow interrupted uploads to resume without restarting.
- Protect upload and download operations with time-limited signed access.
- Detect corrupted chunks and completed files before making them available.
- Keep file metadata separate from binary file content.
- Provide consistent and predictable upload and download workflows.
- Keep local file access isolated from business logic.
- Establish a foundation for authentication, authorization, and deployment automation.

---

## 3. Scope

### 3.1 In Scope

#### Upload Management

- Create an upload session from file metadata.
- Split large uploads into independently transferable chunks.
- Generate time-limited access for chunk uploads.
- Track uploaded and missing chunks.
- Resume interrupted uploads.
- Validate each chunk for integrity.
- Explicitly complete, cancel, or expire an upload.
- Merge and verify the final file before publication.

#### Download Management

- Generate time-limited download access.
- Download completed files as a stream.
- Resume interrupted downloads and request partial content.
- Provide file metadata and cache validation information.

#### Metadata Management

- Maintain file identity, name, type, size, and storage location.
- Track upload progress, status, timestamps, and expiration.
- Store chunk and completed-file integrity information.

#### Operational Management

- Remove abandoned, expired, and cancelled upload data.
- Record request, error, performance, and lifecycle events.
- Provide consistent validation and error responses.

### 3.2 Out of Scope

- User authentication and authorization.
- Virus scanning and content moderation.
- Image or media processing.
- File sharing and folder hierarchy.
- File versioning.
- CDN integration.
- Multi-region storage, replication, and lifecycle policies.
- Multi-tenant quotas or billing.

These capabilities may be considered after the core service is complete.

---

## 4. Stakeholders and Users

### Primary User

An API client that creates upload sessions, transfers file chunks, resumes interrupted transfers, completes uploads, and downloads completed files.

### Project Stakeholders

- **Developer:** Implements, tests, secures, and maintains the service.
- **Operator:** Deploys the service, monitors activity, and handles failures or cleanup.
- **Future Integrator:** Connects user-facing applications to the service.

---

## 5. Core User Journeys

### 5.1 Upload a File

1. The client provides the file name, size, and media type.
2. The service creates an upload session and provides transfer limits.
3. The client uploads the file in chunks using time-limited access.
4. The service verifies and records each successful chunk.
5. The client requests completion after all chunks are present.
6. The service assembles and verifies the file.
7. The file becomes available only after successful verification.

### 5.2 Resume an Upload

1. The client requests the current upload status.
2. The service identifies chunks already received.
3. The client uploads only missing chunks.
4. The normal completion process continues.

### 5.3 Download a File

1. The client requests access to a completed file.
2. The service confirms the file is eligible for download.
3. The service returns time-limited download access.
4. The client streams the full file or requests a selected portion.

### 5.4 Cancel or Expire an Upload

- A client may cancel an active upload.
- An inactive upload expires after a configured period.
- Cancelled or expired upload data is removed by cleanup processing.
- Cancelled, expired, and failed uploads cannot be resumed.

---

## 6. Business Rules

- Uploads begin in a created state and become active after the first valid chunk.
- Chunks may be accepted only while an upload is created or active.
- Uploading all chunks does not automatically complete an upload; the client must request completion.
- Completion is allowed only when every expected chunk has been received.
- Every chunk must pass integrity verification before it is recorded as successful.
- The assembled file must pass final integrity verification before becoming available.
- Only completed files may be downloaded.
- Failed, completed, cancelled, and expired states are final.
- Every valid chunk updates upload progress and recent activity.
- Binary data is stored separately from its metadata.

---

## 7. Quality Requirements

### Performance

- Large files must be transferred and assembled without loading the complete file into memory.
- Upload and download operations should use streaming wherever possible.

### Reliability

- Interrupted uploads must be resumable.
- Corrupted chunks and final files must be rejected.
- Upload state and stored data must remain consistent after failures.

### Security

- Upload and download access must be operation-specific and time-limited.
- Inputs, identifiers, file sizes, chunk positions, and integrity values must be validated.
- Internal storage locations must never be exposed to clients.
- File access must prevent path traversal and filename collisions.
- Secrets must be stored outside source code.

### Maintainability

- Business rules must remain independent of the web framework, database, and storage implementation.
- Components must have clear responsibilities and be independently testable.
- Local filesystem behavior must remain isolated from controllers and business rules.

### Observability

- Requests, failures, lifecycle events, and execution times must be traceable.
- Related activity should be correlated with a request identifier.

---

## 8. Success Criteria

The project is successful when:

- A large file can be uploaded in verified chunks and downloaded intact.
- An interrupted upload can continue using only its missing chunks.
- Invalid, expired, or tampered access is rejected.
- Corrupted chunks and files are never marked as complete.
- Partial and resumed downloads work as expected.
- Inactive and cancelled uploads are cleaned up safely.
- Core upload and download flows are covered by automated tests.

---

## 9. Delivery Roadmap

### Initial Delivery: Single-Server Deployment

- Implement upload and download lifecycles.
- Add resumable chunk transfers and integrity verification.
- Add signed access, cleanup processing, logging, and automated tests.
- Deploy the application, PostgreSQL, and local file storage to one Ubuntu 24.04 server.
- Configure backups and disk-capacity monitoring for metadata and uploaded files.

### Future Enhancements

- Authentication and authorization.
- Automated deployment through GitHub Actions.
- Container-based deployment.
- File retention and lifecycle policies.
- Advanced file-processing workflows.

---

## 10. Key Risks and Mitigations

| Risk                      | Mitigation                                                     |
| ------------------------- | -------------------------------------------------------------- |
| Transfer interruption     | Track chunks independently and support resume.                 |
| File corruption           | Verify each chunk and the final assembled file.                |
| Unauthorized access       | Use short-lived, operation-specific signed access.             |
| Resource exhaustion       | Enforce file and chunk limits and stream data.                 |
| Abandoned temporary data  | Expire inactive uploads and run cleanup processing.            |
| Local disk capacity       | Monitor usage, enforce upload limits, and plan retention.      |
| Inconsistent upload state | Centralize lifecycle rules and persist metadata independently. |
