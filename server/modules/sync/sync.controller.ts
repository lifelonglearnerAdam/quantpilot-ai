import { Body, Controller, Delete, Get, Headers, Param, Post, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';

import { DeleteDocumentBody, DeviceHeartbeatBody, SaveDocumentBody } from './dto/sync.dto';
import { SyncService } from './sync.service';

@Controller('api/sync')
export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  @Get('session')
  session(@Req() req: Request, @Query('workspaceId') workspaceId?: string) {
    return this.syncService.session(req.userContext.userId, workspaceId);
  }

  @Get('bootstrap')
  bootstrap(@Req() req: Request, @Query('workspaceId') workspaceId?: string) {
    return this.syncService.bootstrap(req.userContext.userId, workspaceId);
  }

  @Get('changes')
  changes(
    @Req() req: Request,
    @Query('after') after = '0',
    @Query('limit') limit = '100',
    @Query('workspaceId') workspaceId?: string,
  ) {
    const cursor = Number.parseInt(after, 10);
    const pageSize = Number.parseInt(limit, 10);
    return this.syncService.changes(
      req.userContext.userId,
      Number.isFinite(cursor) ? cursor : 0,
      Number.isFinite(pageSize) ? pageSize : 100,
      workspaceId,
    );
  }

  @Put('documents/:documentType/:documentKey')
  saveDocument(
    @Req() req: Request,
    @Param('documentType') documentType: string,
    @Param('documentKey') documentKey: string,
    @Body() body: SaveDocumentBody,
    @Headers('x-request-id') requestId?: string,
    @Query('workspaceId') workspaceId?: string,
  ) {
    return this.syncService.saveDocument(
      req.userContext.userId,
      documentType,
      documentKey,
      body,
      workspaceId,
      requestId,
    );
  }

  @Delete('documents/:documentType/:documentKey')
  deleteDocument(
    @Req() req: Request,
    @Param('documentType') documentType: string,
    @Param('documentKey') documentKey: string,
    @Body() body: DeleteDocumentBody,
    @Headers('x-request-id') requestId?: string,
    @Query('workspaceId') workspaceId?: string,
  ) {
    return this.syncService.deleteDocument(
      req.userContext.userId,
      documentType,
      documentKey,
      body.baseVersion,
      body.deviceId,
      workspaceId,
      requestId,
    );
  }

  @Post('devices/heartbeat')
  heartbeat(
    @Req() req: Request,
    @Body() body: DeviceHeartbeatBody,
    @Query('workspaceId') workspaceId?: string,
  ) {
    return this.syncService.heartbeat(req.userContext.userId, body, workspaceId);
  }
}
