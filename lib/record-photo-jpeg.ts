// Read actual JPEG structure, not client width, filename, Content-Type or EXIF.
// This is a structural and dimension check, not a full decoder or a measure
// of the original image's compression quality.
export type RecordPhotoJpegDimensions = { width: number; height: number };

export function inspectRecordPhotoJpeg(bytes: Uint8Array): RecordPhotoJpegDimensions {
  const invalid = () => new Error("record_photo_invalid_jpeg");
  if (bytes.length < 16 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw invalid();
  const word = (i: number) => (bytes[i] << 8) | bytes[i + 1];
  let pos = 2;
  let frame: RecordPhotoJpegDimensions | null = null;
  let scanning = false;
  let sawScan = false;
  while (pos < bytes.length) {
    if (scanning) {
      // Entropy data may contain stuffed FF bytes and restart markers.
      if (bytes[pos++] !== 0xff) continue;
      const markerStart = pos - 1;
      while (pos < bytes.length && bytes[pos] === 0xff) pos++;
      if (pos >= bytes.length) throw invalid();
      const next = bytes[pos];
      if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
        pos++;
        continue;
      }
      pos = markerStart;
      scanning = false;
    }
    if (bytes[pos++] !== 0xff) throw invalid();
    while (pos < bytes.length && bytes[pos] === 0xff) pos++;
    if (pos >= bytes.length) throw invalid();
    const marker = bytes[pos++];
    if (marker === 0xd9) {
      if (!frame || !sawScan || pos !== bytes.length) throw invalid();
      return frame;
    }
    if (marker === 0xd8 || marker === 0x00 || marker === 0x01 ||
        (marker >= 0xd0 && marker <= 0xd7) || pos + 2 > bytes.length) throw invalid();
    const length = word(pos);
    if (length < 2 || pos + length > bytes.length) throw invalid();
    const isFrame = marker >= 0xc0 && marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) {
      // Browser-produced record photos are ordinary 8-bit JPEGs. Reject
      // alternate frame encodings or multiple SOF markers rather than taking
      // the first (possibly spoofed) dimensions.
      if (frame || ![0xc0, 0xc1, 0xc2].includes(marker) || length < 11 ||
          bytes[pos + 2] !== 8) throw invalid();
      const height = word(pos + 3);
      const width = word(pos + 5);
      const components = bytes[pos + 7];
      if (!width || !height || ![1, 3].includes(components) ||
          length !== 8 + 3 * components) throw invalid();
      frame = { width, height };
    }
    // DNL can replace an initially-declared height; do not accept it.
    if (marker === 0xdc) throw invalid();
    if (marker === 0xda) {
      if (!frame || length < 8) throw invalid();
      sawScan = true;
      scanning = true;
    }
    pos += length;
  }
  throw invalid();
}

export function checkRecordPhotoJpeg(bytes: Uint8Array, maxEdge: number) {
  const dimensions = inspectRecordPhotoJpeg(bytes);
  if (Math.max(dimensions.width, dimensions.height) > maxEdge) {
    throw new Error("record_photo_quality_exceeds_entitlement");
  }
  return dimensions;
}
