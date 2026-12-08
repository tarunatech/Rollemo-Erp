import { Router } from 'express';
import { getHealthStatus, getLiveness } from './health.controller.js';

const router = Router();

router.get('/', getHealthStatus);
router.get('/live', getLiveness);

export const healthRoutes = router;
