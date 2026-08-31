/**
 * Parse raw Whisper output (SRT or VTT format) into a clean, properly-numbered SRT string.
 *
 * Whisper can output:
 *   - SRT with dot timestamps: 00:00:02.100 --> 00:00:03.900
 *   - VTT format with WEBVTT header
 *   - Already correct SRT with comma timestamps
 *
 * SRT requires comma before milliseconds: 00:00:02,100 --> 00:00:03,900
 *
 * @param {string} whisperOutput - Raw output string from whisper
 * @returns {string} Properly formatted SRT content
 */
export function parseSrtFromWhisper(whisperOutput) {
  if (!whisperOutput || typeof whisperOutput !== 'string') return '';

  const raw = whisperOutput.trim();
  if (raw === '') return '';

  const lines = raw.split('\n');
  const result = [];
  let seqNum = 1;
  let i = 0;

  // Strip WebVTT header if present
  if (lines[0] && lines[0].trim().startsWith('WEBVTT')) {
    i = 1;
    // Skip NOTE sections and blank lines after WEBVTT header
    while (i < lines.length && (lines[i].trim() === '' || lines[i].trim().startsWith('NOTE'))) {
      i++;
    }
  }

  while (i < lines.length) {
    const line = lines[i].trim();

    if (line === '') {
      i++;
      continue;
    }

    // Timestamp line detection: contains -->
    const isTimestamp = line.includes('-->');

    if (isTimestamp) {
      // Normalise timestamp: convert dots to commas before milliseconds
      // Handles both: 00:00:02.100 and 00:00:02,100
      const normalisedTimestamp = line
        .replace(/(\d{2}:\d{2}:\d{2})\.(\d{3})/g, '$1,$2')
        // Also handle short format m:ss.mmm -> 00:0m:ss,mmm (edge case)
        .replace(/(\d{1,2}):(\d{2})\.(\d{3})/g, (_, m, s, ms) => {
          const paddedMin = m.padStart(2, '0');
          return `00:${paddedMin}:${s},${ms}`;
        });

      // Gather text lines
      const textLines = [];
      i++;
      while (i < lines.length && lines[i].trim() !== '') {
        const t = lines[i].trim();
        // Skip lone sequence numbers (whisper sometimes outputs these inside blocks)
        if (/^\d+$/.test(t) && textLines.length === 0) {
          // Could be the sequence number of this block - skip
        } else {
          textLines.push(t);
        }
        i++;
      }

      if (textLines.length > 0) {
        result.push(String(seqNum));
        result.push(normalisedTimestamp);
        result.push(...textLines);
        result.push('');
        seqNum++;
      }
    } else if (/^\d+$/.test(line)) {
      // Pure sequence number line - skip, we renumber ourselves
      i++;
    } else {
      // Unexpected content - skip
      i++;
    }
  }

  // Trim trailing blank lines
  while (result.length > 0 && result[result.length - 1] === '') {
    result.pop();
  }

  if (result.length === 0) return '';

  return result.join('\n') + '\n';
}

/**
 * Validate that a string is plausibly valid SRT content.
 *
 * Checks:
 * - At least one timestamp line (contains -->)
 * - Timestamps use comma separator (SRT format)
 * - At least one sequence number
 *
 * @param {string} srtContent - SRT string to validate
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateSrt(srtContent) {
  const errors = [];

  if (!srtContent || srtContent.trim() === '') {
    return { valid: false, errors: ['字幕內容為空'] };
  }

  const lines = srtContent.split('\n').filter((l) => l.trim() !== '');

  // Check for at least one timestamp
  const timestampLines = lines.filter((l) => l.includes('-->'));
  if (timestampLines.length === 0) {
    errors.push('找不到任何時間戳記');
  }

  // Check timestamp format uses commas (SRT) not dots (VTT)
  const dotTimestamps = timestampLines.filter((l) =>
    /\d{2}:\d{2}:\d{2}\.\d{3}/.test(l)
  );
  if (dotTimestamps.length > 0) {
    errors.push('時間戳記格式不正確（應使用逗號，不是句點）');
  }

  // Check for sequence numbers
  const seqLines = lines.filter((l) => /^\d+$/.test(l.trim()));
  if (seqLines.length === 0) {
    errors.push('找不到序號');
  }

  return {
    valid: errors.length === 0,
    errors,
    subtitleCount: timestampLines.length,
  };
}

/**
 * Count the number of subtitle blocks in an SRT string.
 *
 * @param {string} srtContent - SRT content string
 * @returns {number}
 */
export function countSubtitles(srtContent) {
  if (!srtContent) return 0;
  const matches = srtContent.match(/\d{2}:\d{2}:\d{2}[,\.]\d{3}\s*-->/g);
  return matches ? matches.length : 0;
}

/** Convert SRT into dialogue-only text: one subtitle cue per line. */
export function srtToPlainText(srtContent) {
  if (!srtContent || typeof srtContent !== 'string') return '';

  const dialogueLines = srtContent
    .trim()
    .split(/\n\s*\n/u)
    .map((block) => {
      const lines = block.split('\n').map((line) => line.trim());
      const timestampIndex = lines.findIndex((line) => line.includes('-->'));
      if (timestampIndex < 0) return '';
      return lines.slice(timestampIndex + 1).filter(Boolean).join(' ');
    })
    .filter(Boolean);

  return dialogueLines.length ? `${dialogueLines.join('\n')}\n` : '';
}
