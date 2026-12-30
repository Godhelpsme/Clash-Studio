import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { validateBody, validateParams } from '../middleware/validate.middleware.js';
import {
  filenameParamsSchema,
  saveFileSchema,
  saveRawFileSchema
} from '../validators/file.validator.js';
import {
  listFiles,
  uploadMiddleware,
  uploadFile,
  readFile,
  saveFile,
  saveRawFile,
  deleteFile
} from '../controllers/files.controller.js';

const router = Router();

router.get('/list', authMiddleware, listFiles);
router.post('/upload', authMiddleware, uploadMiddleware, uploadFile);
router.get('/read/:filename(*)', authMiddleware, validateParams(filenameParamsSchema), readFile);
router.post('/save', authMiddleware, validateBody(saveFileSchema), saveFile);
router.post('/save-raw', authMiddleware, validateBody(saveRawFileSchema), saveRawFile);
router.delete('/:filename', authMiddleware, validateParams(filenameParamsSchema), deleteFile);

export default router;
