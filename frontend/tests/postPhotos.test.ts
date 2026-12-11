import {test} from 'node:test';
import assert from 'node:assert/strict';
import {photoPreview,photoIndex,photoOpenIndex} from '../src/components/postPhotos';
for(const count of [0,1,2,3,4,5,9])test(`photo preview ${count} images retains full source and +N`,()=>{
 const source=Array.from({length:count},(_,i)=>`image-${i}`),before=[...source],preview=photoPreview(source);
 assert.equal(preview.images.length,Math.min(count,4));assert.equal(preview.extra,Math.max(0,count-4));assert.deepEqual(source,before);
 if(count){assert.equal(photoIndex(count-1,1,count),0);assert.equal(photoIndex(0,-1,count),count-1);}
});

test('vertical viewer starts at clicked photo or first hidden photo without removing any source image',()=>{
 for(const count of [1,2,3,4,5,10])for(let index=0;index<Math.min(4,count);index++)assert.equal(photoOpenIndex(index,count),index===3&&count>4?4:index);
 const images=['a','b','c','d','e','f'];photoPreview(images);assert.deepEqual(images,['a','b','c','d','e','f']);
});

test('desktop navigation from +N reaches every photo and wraps both directions',()=>{
 for(const count of [5,6,12]){
  let index=photoOpenIndex(3,count);assert.equal(index,4);
  const visited=new Set<number>();
  for(let step=0;step<count;step++){visited.add(index);index=photoIndex(index,1,count);}
  assert.equal(visited.size,count);assert.equal(index,4);
  assert.equal(photoIndex(0,-1,count),count-1);
 }
});
