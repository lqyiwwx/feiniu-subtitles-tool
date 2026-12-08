// 飞牛影视 API 签名（authx）。
// 公式（来自第三方客户端实现 nas-tools/feiniu.py，与前端 JS 一致）：
//   sign = md5( SECRET + '_' + '/v' + apiPath + '_' + nonce + '_' + timestamp + '_' + md5(body) + '_' + apikey )
//   header: authx = 'nonce=' + nonce + '&timestamp=' + timestamp + '&sign=' + sign
// GET 时 body 为空串（md5('')）。
import crypto from 'node:crypto';

const FNOS_SECRET = 'NDzZTVxnRKP8Z0jXg1VAMonaG8akvh';
const FNOS_APIKEY = process.env.FNOS_APIKEY || '16CCEB3D-AB42-077D-36A1-F355324E4237';

export function fnosAuthx(apiPath, bodyText, apikey) {
  const nonce = String(100000 + Math.floor(Math.random() * 900000));
  const ts = String(Date.now());
  const dataHash = crypto.createHash('md5').update(bodyText || '').digest('hex');
  const raw = [FNOS_SECRET, apiPath.startsWith('/v') ? apiPath : '/v' + apiPath, nonce, ts, dataHash, apikey || FNOS_APIKEY].join('_');
  const sign = crypto.createHash('md5').update(raw).digest('hex');
  return 'nonce=' + nonce + '&timestamp=' + ts + '&sign=' + sign;
}

export function fnosHeaders(apiPath, bodyText, extra) {
  const h = Object.assign({}, extra || {});
  h.authx = fnosAuthx(apiPath, bodyText);
  return h;
}
