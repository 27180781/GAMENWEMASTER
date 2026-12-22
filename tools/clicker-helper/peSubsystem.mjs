// כותרת ה-PE: הופך קובץ קונסולה (subsystem 3) לקובץ חלונות (2), כדי ש-Windows
// לא יפתח חלון מסוף כשהעוזר עולה. Node מטפל בכך שאין לו stdout.
const IMAGE_SUBSYSTEM_WINDOWS_GUI = 2;
const IMAGE_SUBSYSTEM_WINDOWS_CUI = 3;

/**
 * @param {Buffer} buf
 * @returns {number} ההיסט של שדה ה-Subsystem
 */
export function subsystemOffset(buf) {
  if (buf.length < 0x40 || buf.toString('latin1', 0, 2) !== 'MZ') throw new Error('לא קובץ PE (MZ)');
  const pe = buf.readUInt32LE(0x3c);
  if (buf.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw new Error('לא קובץ PE');
  const optional = pe + 24;
  const magic = buf.readUInt16LE(optional);
  if (magic !== 0x10b && magic !== 0x20b) throw new Error(`Optional header לא מוכר (${magic.toString(16)})`);
  // השדה באותו היסט ב-PE32 וב-PE32+.
  return optional + 68;
}

/**
 * @param {Buffer} buf
 * @returns {Buffer}
 */
export function setGuiSubsystem(buf) {
  const at = subsystemOffset(buf);
  const now = buf.readUInt16LE(at);
  if (now !== IMAGE_SUBSYSTEM_WINDOWS_CUI && now !== IMAGE_SUBSYSTEM_WINDOWS_GUI) throw new Error(`subsystem לא צפוי: ${now}`);
  const copy = Buffer.from(buf);
  copy.writeUInt16LE(IMAGE_SUBSYSTEM_WINDOWS_GUI, at);
  return copy;
}
