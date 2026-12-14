export function modelFileFormat(file: File) {
  if (!/\.(nam|wav)$/i.test(file.name))
    throw new Error('Choose .nam captures or .wav IRs');
  if (!file.size || file.size > 32 * 1024 * 1024)
    throw new Error('Each file must contain 1 byte to 32 MB');
  return /\.nam$/i.test(file.name) ? 'nam' : 'ir';
}
