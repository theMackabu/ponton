import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { Db } from '../packages/server/db.ts'
import { encryptStored } from '../packages/server/upgrade.ts'
import { Vault } from '../packages/server/vault.ts'

test('stored secrets are encrypted exactly once, whatever they look like', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ponton-upgrade-'))
  try {
    const db = new Db(join(dir, 'ponton.db'))
    const vault = new Vault(dir)
    const stored = () =>
      Object.fromEntries(
        db.all<{ key: string; value: string }>('SELECT key, value FROM secrets').map((s) => [s.key, s.value]),
      )

    const plain = { ORDINARY: 'hunter2', LOOKS_ENCRYPTED: 'v1:not-really', ALREADY: 'sealed before the marker existed' }
    db.run("INSERT INTO secrets (repo, key, value) VALUES ('demo', 'ORDINARY', ?)", plain.ORDINARY)
    db.run("INSERT INTO secrets (repo, key, value) VALUES ('demo', 'LOOKS_ENCRYPTED', ?)", plain.LOOKS_ENCRYPTED)
    db.run("INSERT INTO secrets (repo, key, value) VALUES ('demo', 'ALREADY', ?)", vault.encrypt(plain.ALREADY))
    db.run("INSERT INTO repos (name, url, webhookSecret, createdAt) VALUES ('demo', '/x', 'v1:hook', 'now')")

    encryptStored(db, vault)
    const first = stored()
    for (const [key, value] of Object.entries(plain)) {
      assert.notEqual(first[key], value)
      assert.equal(vault.decrypt(first[key]), value)
    }
    const hook = db.get<{ webhookSecret: string }>('SELECT webhookSecret FROM repos')!.webhookSecret
    assert.equal(vault.decrypt(hook), 'v1:hook')

    encryptStored(db, vault)
    assert.deepEqual(stored(), first)
    db.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
