import { createApplication } from "./application.js";
import { config } from "./config/config.js";
import { sequelize } from "./database/sequelize.js";
import { CleanupCancelledUploadsJob } from "./jobs/cleanup-cancelled-uploads.job.js";
import { CleanupExpiredUploadsJob } from "./jobs/cleanup-expired-uploads.job.js";
import { appLogger } from "./logger/app-logger.js";
import { SequelizeUploadChunkRepository } from "./repositories/sequelize-upload-chunk.repository.js";
import { SequelizeUploadRepository } from "./repositories/sequelize-upload.repository.js";
import { DownloadService } from "./services/download.service.js";
import { SignedUrlService } from "./services/signed-url.service.js";
import { UploadChunkService } from "./services/upload-chunk.service.js";
import { UploadService } from "./services/upload.service.js";
import { LocalStorageProvider } from "./storage/local-storage.provider.js";

const uploadRepository = new SequelizeUploadRepository(sequelize);
const uploadChunkRepository = new SequelizeUploadChunkRepository(sequelize);
const storageProvider = new LocalStorageProvider(
	config.uploadRoot,
	appLogger.child("LocalStorageProvider"),
);
const signedUrlService = new SignedUrlService(
	config.signingSecret,
	config.signedUrlExpirationSeconds,
	appLogger.child("SignedUrlService"),
);
const uploadService = new UploadService(
	uploadRepository,
	uploadChunkRepository,
	storageProvider,
	config,
	appLogger.child("UploadService"),
);
const uploadChunkService = new UploadChunkService(
	uploadRepository,
	uploadChunkRepository,
	storageProvider,
	signedUrlService,
	config.uploadExpirationSeconds,
	appLogger.child("UploadChunkService"),
);
const downloadService = new DownloadService(
	uploadRepository,
	storageProvider,
	signedUrlService,
	appLogger.child("DownloadService"),
);

export const cleanupJobs = [
	new CleanupExpiredUploadsJob(
		uploadRepository,
		uploadChunkRepository,
		storageProvider,
		appLogger.child("CleanupExpiredUploadsJob"),
	),
	new CleanupCancelledUploadsJob(
		uploadRepository,
		uploadChunkRepository,
		storageProvider,
		appLogger.child("CleanupCancelledUploadsJob"),
	),
];

export const app = createApplication({
	uploadService,
	uploadChunkService,
	downloadService,
	logger: appLogger,
});