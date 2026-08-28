const SUPPORTED_AUDIO_EXTENSIONS = new Set([
  'mp4', 'mp3', 'm4a', 'wav', 'mkv', 'mov', 'avi', 'flac', 'ogg', 'wma', 'aac',
]);

/**
 * Get the file extension (without leading dot) from a filename or path.
 *
 * @param {string} filename
 * @returns {string} lowercase extension, e.g. 'mp4'
 */
export function getFileExtension(filename) {
  if (!filename) return '';
  const parts = filename.split('.');
  if (parts.length < 2) return '';
  return parts[parts.length - 1].toLowerCase();
}

/**
 * Check if a filename refers to a supported audio/video file.
 *
 * @param {string} filename
 * @returns {boolean}
 */
export function isAudioFile(filename) {
  const ext = getFileExtension(filename);
  return SUPPORTED_AUDIO_EXTENSIONS.has(ext);
}

/**
 * Format a byte count as a human-readable string.
 * Uses SI units: KB, MB, GB.
 *
 * @param {number} bytes
 * @returns {string} e.g. '1.53 GB', '488 MB', '77.7 MB'
 */
export function formatFileSize(bytes) {
  if (typeof bytes !== 'number' || bytes < 0) return '未知大小';
  if (bytes === 0) return '0 B';

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const k = 1024;
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const value = bytes / Math.pow(k, i);

  // Show 1 decimal place for MB and above
  const formatted = i >= 2 ? value.toFixed(1) : Math.round(value).toString();
  return `${formatted} ${units[i]}`;
}

/**
 * Get the basename of a file path without the extension.
 *
 * @param {string} filepath - Full file path or filename
 * @returns {string} Filename without extension
 */
export function getBasename(filepath) {
  if (!filepath) return '';

  // Normalise separators
  const normalised = filepath.replace(/\\/g, '/');
  const filename = normalised.split('/').pop() || '';

  const lastDot = filename.lastIndexOf('.');
  if (lastDot <= 0) return filename;

  return filename.slice(0, lastDot);
}

/**
 * Get the full filename (with extension) from a path.
 *
 * @param {string} filepath
 * @returns {string}
 */
export function getFilename(filepath) {
  if (!filepath) return '';
  const normalised = filepath.replace(/\\/g, '/');
  return normalised.split('/').pop() || '';
}
