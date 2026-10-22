const IMPORT_CONTACT_TOKEN = 'contacts.importContactToken';
const REDACTED = '[contact token redacted]';

// Keep the replacement at the logging boundary: API errors and watchdogs log
// params, while the transport logs both the RPC result and its enclosing
// MTProto messages. Never mutate the objects used by the real request.
function redactValue(value: any, depth = 0): any {
  if(!value || typeof(value) !== 'object') return value;

  if(value._ === 'exportedContactToken') {
    return {...value, url: REDACTED};
  }

  if(value.humanReadable === IMPORT_CONTACT_TOKEN) {
    return {...value, body: REDACTED};
  }

  const field = value._ === 'rpc_result' ? 'result' :
    value._ === 'message' ? 'body' :
    value._ === 'msg_container' ? 'messages' : undefined;
  if(field) {
    if(depth > 8) return REDACTED;
    const original = value[field];
    const redacted = field === 'messages' && Array.isArray(original) ?
      original.map((message) => redactValue(message, depth + 1)) :
      redactValue(original, depth + 1);
    if(redacted !== value[field]) return {...value, [field]: redacted};
  }

  return value;
}

export default function redactContactTokenLogArgs(args: any[]) {
  const isImport = args.includes(IMPORT_CONTACT_TOKEN);
  return args.map((arg) => {
    if(isImport && arg && typeof(arg) === 'object' && typeof(arg.token) === 'string') {
      return {...arg, token: REDACTED};
    }

    return redactValue(arg);
  });
}
