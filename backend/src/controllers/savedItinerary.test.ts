import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { Response } from 'express';
import type { AuthRequest } from '../middlewares/authMiddleware.js';
import Trip from '../models/Trip.js';
import AIItinerary from '../models/AIItinerary.js';
import { manageSaved } from './groupItineraryController.js';

test('saved metadata requires ownership, revision and never changes plan or trip data', async () => {
  let status = 200;
  const res = { status(code:number){status=code;return this;},json(){return this;} } as unknown as Response;
  const req = { user:{userId:'507f1f77bcf86cd799439011'},params:{tripId:'507f1f77bcf86cd799439012'},body:{title:'Journey',revision:2} } as unknown as AuthRequest;
  let permitted = false;
  const exists = mock.method(Trip,'exists',async()=>permitted ? {_id:'507f1f77bcf86cd799439012'} : null);
  const update = mock.method(AIItinerary,'updateOne',async()=>({modifiedCount:1}));
  try {
    await manageSaved(req,res);
    assert.equal(status,403);assert.equal(update.mock.callCount(),0);
    permitted = true;
    status=200;await manageSaved(req,res);assert.equal(status,200);
    const args=update.mock.calls[0]!.arguments;
    assert.deepEqual(args[0],{_id:req.params.tripId,ownerId:req.user!.userId,revision:2,archived:{$ne:true}});
    assert.deepEqual(args[1],{$set:{title:'Journey'},$inc:{revision:1}});
    req.body={archive:true,revision:3};await manageSaved(req,res);
    assert.deepEqual(update.mock.calls[1]!.arguments[1],{$set:{archived:true},$inc:{revision:1}});
    update.mock.mockImplementation(async()=>({modifiedCount:0}));
    await manageSaved(req,res);assert.equal(status,409);
  } finally { exists.mock.restore();update.mock.restore(); }
});
