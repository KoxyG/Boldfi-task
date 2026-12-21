import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

@ApiTags('health')
@Controller()
export class AppController {
  /** Liveness check. Marked @Public() in Step 3 when the global auth guard arrives. */
  @Get('health')
  health(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
