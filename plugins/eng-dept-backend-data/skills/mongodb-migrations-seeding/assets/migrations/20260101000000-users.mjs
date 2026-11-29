// Safe to rerun: every step tolerates having been applied already.
const validator = {
  $jsonSchema: {
    bsonType: 'object',
    required: ['email', 'createdAt'],
    properties: { email: { bsonType: 'string' }, createdAt: { bsonType: 'date' } },
  },
};

export const up = async (db) => {
  if (!(await db.listCollections({ name: 'users' }).hasNext())) await db.createCollection('users');
  await db.command({ collMod: 'users', validator, validationLevel: 'moderate', validationAction: 'error' });
  // createIndex with the same name and options is a no-op; with different options it throws.
  await db.collection('users').createIndex({ email: 1 }, { name: 'users_email_unique', unique: true });
};

// Undoes the index and validator. It does not drop the collection: that would delete data.
export const down = async (db) => {
  await db.collection('users').dropIndex('users_email_unique');
  await db.command({ collMod: 'users', validator: {}, validationLevel: 'off' });
};
