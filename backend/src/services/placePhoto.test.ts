import {test} from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import {getPlacePhoto,PhotoIdentityError} from './placePhoto.js';

test('changed OSM identity blocks unrelated Wikipedia fallback',async(t)=>{
  t.mock.method(mongoose.connection,'collection',()=>({findOne:async()=>({name:'Old landmark',location:{coordinates:[109,12]},osmTags:{}})}) as never);
  let wikiRequests=0;
  t.mock.method(globalThis,'fetch',async(input:Parameters<typeof fetch>[0])=>{
    if(String(input).includes('wikimedia')||String(input).includes('wikipedia')||String(input).includes('wikidata'))wikiRequests++;
    return new Response(JSON.stringify([{osm_type:'node',osm_id:99881,name:'Different museum',lat:'12',lon:'109',namedetails:{name:'Different museum'}}]));
  });
  await assert.rejects(getPlacePhoto('osm-node-99881',{name:'Old landmark',lat:12,lon:109}),PhotoIdentityError);
  assert.equal(wikiRequests,0);
});

for (const near of [true,false]) test(`search fallback requires exact normalized name and coordinates: ${near}`,async(t)=>{
  const name='Điểm tham quan kiểm thử';
  t.mock.method(mongoose.connection,'collection',()=>({findOne:async()=>({name,location:{coordinates:[109,12]},osmTags:{}})}) as never);
  t.mock.method(globalThis,'fetch',async(input:Parameters<typeof fetch>[0])=>{
    const url=new URL(String(input));
    let body:unknown={query:{pages:[]}};
    if(url.pathname.includes('lookup'))body=[];
    else if(url.searchParams.get('action')==='wbsearchentities')body={search:[{id:'Q991'}]};
    else if(url.searchParams.get('action')==='wbgetentities')body={entities:{Q991:{id:'Q991',labels:{vi:{value:name}},claims:{P625:[{mainsnak:{datavalue:{value:{latitude:near?12:16,longitude:109}}}}],P18:[{mainsnak:{datavalue:{value:'Verified landmark.jpg'}}}]}}}};
    else if(url.hostname==='commons.wikimedia.org')body={query:{pages:[{imageinfo:[{mime:'image/jpeg',thumburl:'https://upload.wikimedia.org/verified.jpg',descriptionurl:'https://commons.wikimedia.org/wiki/File:Verified_landmark.jpg',extmetadata:{LicenseShortName:{value:'Public domain'}}}]}]}};
    return new Response(JSON.stringify(body));
  });
  const photo=await getPlacePhoto(near?'osm-node-991':'osm-node-992',{name,lat:12,lon:109});
  assert.equal(!!photo,near);
});
test('rejects invalid identity without requesting a provider',async(t)=>{
  let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;throw new Error('Unexpected request');});
  assert.equal(await getPlacePhoto('bad-id'),null);assert.equal(calls,0);
});
test('does not attach a same-name photo to different coordinates',async(t)=>{
  t.mock.method(mongoose.connection,'collection',()=>({findOne:async()=>({name:'Test bay',location:{coordinates:[106,20]},osmTags:{wikidata:'Q123'}})}) as never);
  assert.equal(await getPlacePhoto('osm-node-123',{name:'Test bay',lat:21,lon:107}),null);
});
test('uses OSM-linked Commons photo only with author and reusable license',async(t)=>{
  t.mock.method(mongoose.connection,'collection',()=>({findOne:async()=>({name:'Test bay',location:{coordinates:[106,20]},osmTags:{wikidata:'Q123'}})}) as never);
  t.mock.method(globalThis,'fetch',async(input:Parameters<typeof fetch>[0])=>{
    const url=String(input);
    const body=url.includes('wikidata.org')?{entities:{Q123:{id:'Q123',claims:{P18:[{mainsnak:{datavalue:{value:'Test bay.jpg'}}}]}}}}:{query:{pages:[{imageinfo:[{mime:'image/jpeg',thumburl:'https://upload.wikimedia.org/test.jpg',descriptionurl:'https://commons.wikimedia.org/wiki/File:Test_bay.jpg',extmetadata:{LicenseShortName:{value:'CC BY-SA 4.0'},Artist:{value:'Test author'},LicenseUrl:{value:'https://creativecommons.org/licenses/by-sa/4.0/'}}}]}]}};
    return new Response(JSON.stringify(body));
  });
  const photo=await getPlacePhoto('osm-node-124',{name:'Test bay',lat:20,lon:106});
  assert.equal(photo?.evidence,'osm-wikidata');assert.equal(photo?.author,'Test author');assert.equal(photo?.license,'CC BY-SA 4.0');
});
test('Wikipedia image without P18 must have matching entity and Commons license, supports thumb domain',async(t)=>{
  t.mock.method(mongoose.connection,'collection',()=>({findOne:async()=>({name:'Test city',location:{coordinates:[106,20]},osmTags:{wikidata:'Q456'}})}) as never);
  t.mock.method(globalThis,'fetch',async(input:Parameters<typeof fetch>[0])=>{
    const url=String(input);
    const data=url.includes('wikidata.org')?{entities:{Q456:{id:'Q456',sitelinks:{viwiki:{title:'Test city'}}}}}:url.includes('vi.wikipedia.org')?{query:{pages:[{pageimage:'Test city.jpg',pageprops:{wikibase_item:'Q456'}}]}}:{query:{pages:[{imageinfo:[{mime:'image/jpeg',thumburl:'https://thumb.wikimedia.org/test.jpg',descriptionurl:'https://commons.wikimedia.org/wiki/File:Test_city.jpg',extmetadata:{LicenseShortName:{value:'Public domain'}}}]}]}};
    return new Response(JSON.stringify(data));
  });
  const photo=await getPlacePhoto('osm-node-456',{name:'Test city',lat:20,lon:106});
  assert.equal(photo?.imageUrl,'https://thumb.wikimedia.org/test.jpg');
  assert.equal(photo?.license,'Public domain');
});
test('Wikipedia image from a different entity is not accepted',async(t)=>{
  t.mock.method(mongoose.connection,'collection',()=>({findOne:async()=>({name:'Test city',location:{coordinates:[106,20]},osmTags:{wikidata:'Q789'}})}) as never);
  let commonsCalls=0;
  t.mock.method(globalThis,'fetch',async(input:Parameters<typeof fetch>[0])=>{
    const url=String(input);if(url.includes('commons.wikimedia.org'))commonsCalls++;
    return new Response(JSON.stringify(url.includes('wikidata.org')?{entities:{Q789:{id:'Q789',sitelinks:{viwiki:{title:'Test city'}}}}}:{query:{pages:[{pageimage:'Other city.jpg',pageprops:{wikibase_item:'Q999'}}]}}));
  });
  assert.equal(await getPlacePhoto('osm-node-789',{name:'Test city',lat:20,lon:106}),null);
  assert.equal(commonsCalls,0);
});
