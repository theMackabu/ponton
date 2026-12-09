import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const PREFIX = 'v1:'

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

function loadKey(dataDir: string): Buffer {
  if (process.env.PONTON_SECRET_KEY) return createHash('sha256').update(process.env.PONTON_SECRET_KEY).digest()
  const file = join(dataDir, 'secret.key')
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 })
  return Buffer.from(readFileSync(file, 'utf8').trim(), 'hex')
}

export class Vault {
  private key: Buffer

  constructor(dataDir: string) {
    this.key = loadKey(dataDir)
    if (this.key.length !== 32) throw new Error('the secret key must be 32 bytes')
  }

  encrypt(text: string): string {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.key, iv)
    const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
    return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')
  }

  decrypt(value: string): string {
    try {
      if (!value.startsWith(PREFIX)) throw new Error('not encrypted')
      const raw = Buffer.from(value.slice(PREFIX.length), 'base64')
      const decipher = createDecipheriv('aes-256-gcm', this.key, raw.subarray(0, 12))
      decipher.setAuthTag(raw.subarray(12, 28))
      return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')
    } catch {
      throw new Error('a secret could not be decrypted: the secret key does not match the one it was stored with')
    }
  }

  opens(value: string): boolean {
    try {
      this.decrypt(value)
      return true
    } catch {
      return false
    }
  }
}
