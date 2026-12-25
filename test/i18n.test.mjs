import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../web/i18n.js';

test('translate: English passes through, Turkish translates known strings', () => {
  assert.equal(translate('Settings', 'en'), 'Settings');
  assert.equal(translate('Settings', 'tr'), 'Ayarlar');
  assert.equal(translate('Some user text nobody translated', 'tr'), 'Some user text nobody translated');
  assert.equal(translate('', 'tr'), '');
});
