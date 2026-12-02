import test from "node:test";
import assert from "node:assert/strict";
import { inspectRecordPhotoJpeg, checkRecordPhotoJpeg } from "../lib/record-photo-jpeg.ts";

function frame(width, height, marker = 0xc0) {
  return [255,marker,0,17,8,height>>8,height&255,width>>8,width&255,3,
    1,0x11,0,2,0x11,1,3,0x11,1];
}
const scan = [255,0xda,0,12,3,1,0,2,0,3,0,0,63,0,10,255,0,20,255,0xd0,21];
const jpeg = (w,h,extra=[]) => Uint8Array.from([255,216,...frame(w,h),...extra,...scan,255,217]);
test("actual JPEG dimensions, inclusive standard edge and portrait orientation", () => {
  assert.deepEqual(checkRecordPhotoJpeg(jpeg(1800,1200),1800),{width:1800,height:1200});
  assert.deepEqual(checkRecordPhotoJpeg(jpeg(600,1800),1800),{width:600,height:1800});
  assert.throws(()=>checkRecordPhotoJpeg(jpeg(1801,1200),1800),/quality_exceeds/);
  assert.throws(()=>checkRecordPhotoJpeg(jpeg(1200,2400),1800),/quality_exceeds/);
  assert.deepEqual(checkRecordPhotoJpeg(jpeg(600,400),600),{width:600,height:400});
  assert.throws(()=>checkRecordPhotoJpeg(jpeg(601,400),600),/quality_exceeds/);
});
test("reject non-JPEG, incomplete headers, appended content and unsupported DNL", () => {
  assert.throws(()=>inspectRecordPhotoJpeg(new Uint8Array(40)),/invalid_jpeg/);
  assert.throws(()=>inspectRecordPhotoJpeg(jpeg(800,600).slice(0,-2)),/invalid_jpeg/);
  assert.throws(()=>inspectRecordPhotoJpeg(Uint8Array.from([...jpeg(800,600),1])),/invalid_jpeg/);
  assert.throws(()=>inspectRecordPhotoJpeg(jpeg(800,600,[255,220,0,4,0,1])),/invalid_jpeg/);
});
test("reject spoofed first frame followed by a second higher-resolution frame", () => {
  assert.throws(()=>inspectRecordPhotoJpeg(jpeg(400,300,frame(2400,1800))),/invalid_jpeg/);
});
