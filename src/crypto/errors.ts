/** 口令解不开任何一个密钥槽。 */
export class WrongPassphraseError extends Error {
  constructor(message = '口令不对。检查大小写和输入法后再试一次') {
    super(message);
    this.name = 'WrongPassphraseError';
  }
}

/**
 * 解密失败的原因：
 *  - format  ：不是 OurAtlas 的密文（文件头、版本或长度不对），或 vault.json 的密钥槽残缺
 *  - auth    ：密钥不对、附加数据（AAD）不匹配，或密文被改动过
 *  - payload ：密文本身没问题，但解出来的内容不是预期的压缩 JSON
 *  - key     ：给出的密钥本身不合法（例如分享链接被截断）
 */
export type DecryptReason = 'format' | 'auth' | 'payload' | 'key';

const DEFAULT_MESSAGE: Record<DecryptReason, string> = {
  format: '这不是 OurAtlas 的加密文件，或者文件不完整',
  auth: '解不开：密钥不对，或者文件被改动过',
  payload: '文件解开了，但里面的内容读不出来',
  key: '密钥不完整。检查链接有没有被截断',
};

/** 解密失败。用 `reason` 区分是格式不对、认证失败、内容损坏还是密钥不合法。 */
export class DecryptError extends Error {
  readonly reason: DecryptReason;

  constructor(reason: DecryptReason, message: string = DEFAULT_MESSAGE[reason]) {
    super(message);
    this.name = 'DecryptError';
    this.reason = reason;
  }
}
