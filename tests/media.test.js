import test from 'node:test';
import assert from 'node:assert/strict';

import { isPersistedPhotoUri } from '../src/services/media/photoRefHelper.js';

test('isPersistedPhotoUri: distinguishes temporary picker URIs from permanent documentDirectory paths', () => {
  assert.equal(
    isPersistedPhotoUri('file:///data/user/0/host.exp.exponent/cache/ImagePicker/temp123.jpg'),
    false
  );
  assert.equal(
    isPersistedPhotoUri('file:///data/user/0/host.exp.exponent/files/room_photos/room_1730000.jpg'),
    true
  );
  assert.equal(isPersistedPhotoUri(null), false);
});
