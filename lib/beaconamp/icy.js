// ICY (Shoutcast/Icecast) metadata demuxer. With `Icy-MetaData: 1`, a station interleaves its
// audio with metadata: every `metaint` audio bytes come one length byte (× 16 = metadata size),
// then that many bytes such as `StreamTitle='Artist - Song';`. The browser can't play that, so
// the relay strips it and keeps the title. Pure: works across arbitrary chunk boundaries.

const TITLE_RE = /StreamTitle='(.*?)';/s;
const utf8 = new TextDecoder('utf-8', { fatal: true });
const latin1 = new TextDecoder('latin1');

// utf-8 when it is valid, latin-1 otherwise (old Shoutcast servers send latin-1).
export function decodeTitle(bytes) {
  try { return utf8.decode(bytes); } catch { return latin1.decode(bytes); }
}

export function parseMetadata(buf) {
  // latin-1 maps bytes 1:1, so indexes in the string are indexes in the buffer.
  const m = TITLE_RE.exec(Buffer.from(buf).toString('latin1'));
  if (!m) return null;
  const start = m.index + 'StreamTitle=\''.length;
  const title = decodeTitle(Buffer.from(buf).subarray(start, start + m[1].length)).replace(/\0+$/, '').trim();
  return title || null;
}

export function createIcyDemuxer(metaint) {
  const every = Number.isFinite(Number(metaint)) ? Math.max(0, Math.floor(Number(metaint))) : 0;
  let phase = 'audio';  // 'audio' | 'len' | 'meta'
  let left = every;     // bytes left in the current phase
  let meta = [];        // metadata pieces collected so far

  return {
    push(chunk) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (!every) return { audio: buf.length ? [buf] : [] };
      const audio = [];
      let title;
      let i = 0;
      while (i < buf.length) {
        if (phase === 'audio') {
          const n = Math.min(left, buf.length - i);
          audio.push(buf.subarray(i, i + n));
          i += n; left -= n;
          if (left === 0) phase = 'len';
        } else if (phase === 'len') {
          left = buf[i] * 16; i += 1;
          if (left === 0) { phase = 'audio'; left = every; } else { phase = 'meta'; meta = []; }
        } else {
          const n = Math.min(left, buf.length - i);
          meta.push(buf.subarray(i, i + n));
          i += n; left -= n;
          if (left === 0) {
            const t = parseMetadata(Buffer.concat(meta));
            if (t) title = t;
            meta = []; phase = 'audio'; left = every;
          }
        }
      }
      return title ? { audio, title } : { audio };
    },
  };
}

// Bitrate, sample rate and channels from a station's response headers: icy-br
// ("192" or "192,192"), icy-sr, and Icecast's ice-audio-info ("ice-samplerate=44100;ice-bitrate=128;
// ice-channels=2"). Anything missing or implausible is left out, so the LCD keeps its "---".
export function streamInfo(headers = {}) {
  const h = (k) => String(headers[k] ?? '');
  const info = {};
  for (const part of h('ice-audio-info').split(';')) {
    const [k, v] = part.split('=').map((x) => (x || '').trim().toLowerCase());
    if (k === 'ice-bitrate' || k === 'bitrate') info.br = Number(v);
    else if (k === 'ice-samplerate' || k === 'samplerate') info.sr = Number(v);
    else if (k === 'ice-channels' || k === 'channels') info.ch = Number(v);
  }
  const br = Number(h('icy-br').split(',')[0]);
  const sr = Number(h('icy-sr'));
  if (br) info.br = br;
  if (sr) info.sr = sr;
  const out = {};
  if (Number.isInteger(info.br) && info.br >= 8 && info.br <= 3200) out.br = info.br;
  if (Number.isInteger(info.sr) && info.sr >= 8000 && info.sr <= 192000) out.sr = info.sr;
  if (info.ch === 1 || info.ch === 2) out.ch = info.ch;
  return out;
}
