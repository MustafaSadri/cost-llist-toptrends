// Minimal structured logger (one JSON-ish line per event, readable in Render logs).
function write(level, message, meta) {
  const time = new Date().toISOString();
  const extra = meta && Object.keys(meta).length ? ' ' + JSON.stringify(meta) : '';
  const line = `${time} ${level.toUpperCase().padEnd(5)} ${message}${extra}`;
  if (level === 'error' || level === 'warn') console.error(line);
  else console.log(line);
}

export const logger = {
  info: (m, meta) => write('info', m, meta),
  warn: (m, meta) => write('warn', m, meta),
  error: (m, meta) => write('error', m, meta),
  debug: (m, meta) => {
    if (process.env.LOG_LEVEL === 'debug') write('debug', m, meta);
  },
};
