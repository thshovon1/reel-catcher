const assert = require('node:assert/strict');
require(require('node:path').resolve(process.env.REEL_APP || __dirname + '/../extension', 'montage.js'));
const { dimensions, region, peaks, seconds, compositor } = ReelMontage;
assert.deepEqual(dimensions(1920,1080,1280),[1280,720]);
assert.deepEqual(dimensions(721,1281,1280),[720,1280]);
assert.deepEqual(dimensions(640,360,1920),[640,360]);
assert.deepEqual(region(100,200,{mx:95,my:90,mw:40,mh:15}),[60,170,40,30]);
assert.deepEqual([...peaks({numberOfChannels:2,getChannelData:c=>c?[0,0,0,-1]:[0,.5,0,0]},2)],[.5,1]);
assert.equal(seconds([{start:1,end:2.5},{start:5,end:6}]),2.5);
const calls=[];
const g = new Proxy({}, {get:(obj,k)=>obj[k]||((...args)=>calls.push([k,...args]))});
global.document={createElement:()=>({getContext:()=>g})};
const draw = compositor({width:800,height:600,getContext:()=>g});
for (const mask of ['pixel','blur','solid','off']) {
  calls.length=0;
  draw({videoWidth:800,videoHeight:600},{look:'vivid',light:'100',contrast:'110',mask,mx:25,my:25,mw:25,mh:25,headline:'Heading',subtitle:'Bottom',stamp:'Mark'});
  assert.deepEqual(calls.filter(c=>c[0]==='fillText').map(c=>c[1]),['Heading','Bottom','Mark']);
  assert.equal(calls.filter(c=>c[0]==='drawImage').length, ['pixel','blur'].includes(mask)?3:1);
  assert.equal(calls.filter(c=>c[0]==='fillRect').length, mask==='off'?1:2);
}
console.log('Montage math, layout, audio peaks, text and masks passed');
