import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mealPortions } from './mealEstimate.js';
test('portion estimate rounds up and explicitly labels child assumptions',()=>{
  assert.equal(mealPortions(4,0).servings,4);
  assert.equal(mealPortions(3,1).servings,4);
  assert.equal(mealPortions(2,2).servings,3);
  assert.match(mealPortions(2,2).description,/tạm tính/);
});
