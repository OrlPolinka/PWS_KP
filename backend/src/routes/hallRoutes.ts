import { Router } from 'express';
import { HallController } from '../controllers';
import { authenticate, authorize } from '../middleware/auth';

const router = Router();

router.use(authenticate, authorize('admin'));
router.get('/', HallController.getAll);
router.post('/', HallController.create);
router.put('/:id', HallController.update);
router.patch('/:id/active', HallController.setActive);
router.delete('/:id/permanent', HallController.permanentlyDelete);

export default router;
