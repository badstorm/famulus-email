// The modules' config sections against the core's validation: the documented section is valid, mistakes are named,
// the password is a secret; the modules load on a core without the Web UI.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateSection, maskSecrets } = require('@duckpage/famulus');
const { MODULES } = require('../dist/index');

const imap = MODULES.find((m) => m.name === 'imap');

test('the documented mail section is valid; mistakes are named', () => {
  const schema = imap.configSection.schema;
  const section = {
    host: 'imap.example.com', port: 993, username: 'agent@example.com', password: 'pw', folder: 'INBOX',
    ssl_verify: true, ignore_senders: ['no-reply@'], smtp_host: 'smtp.example.com', smtp_port: 587, smtp_secure: false,
  };
  assert.deepEqual(validateSection(schema, section), []);
  const errors = validateSection(schema, { host: 'x', port: 'imap', user: 'me' });
  assert.equal(errors.length, 2, errors.join('; '));
  assert.equal(maskSecrets(section, schema).password, '***');
  assert.equal(maskSecrets(section, schema).username, 'agent@example.com');
});

test('mail and email_assistant are described (the mailer reads mail too); no Web UI members', () => {
  assert.deepEqual(MODULES.filter((m) => m.configSection).map((m) => m.configSection.section), ['mail', 'email_assistant']);
  for (const m of MODULES) {
    for (const legacy of ['webui', 'navItems', 'configTabs']) assert.equal(m[legacy], undefined, `${m.name}.${legacy}`);
  }
  assert.equal(typeof imap.actions.check.run, 'function');
});
