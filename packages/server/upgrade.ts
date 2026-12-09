import type { Db } from './db.ts'
import type { Vault } from './vault.ts'

const MARKER = 'secretsEncrypted'

export function encryptStored(db: Db, vault: Vault) {
  if (db.get('SELECT 1 FROM meta WHERE key = ?', MARKER)) return
  const seal = (value: string) => (vault.opens(value) ? value : vault.encrypt(value))

  db.transaction(() => {
    const secrets = db.all<{ repo: string; key: string; value: string }>('SELECT repo, key, value FROM secrets')
    for (const { repo, key, value } of secrets) {
      db.run('UPDATE secrets SET value = ? WHERE repo = ? AND key = ?', seal(value), repo, key)
    }
    const repos = db.all<{ name: string; webhookSecret: string }>(
      'SELECT name, webhookSecret FROM repos WHERE webhookSecret IS NOT NULL',
    )
    for (const { name, webhookSecret } of repos) {
      db.run('UPDATE repos SET webhookSecret = ? WHERE name = ?', seal(webhookSecret), name)
    }
    db.run('INSERT INTO meta (key, value) VALUES (?, ?)', MARKER, new Date().toISOString())
  })
}
