// Reference data only. $setOnInsert keeps values that operators changed later.
export const seed = async (db) => {
  for (const [key, label] of [['admin', 'Administrator'], ['member', 'Member']]) {
    await db.collection('roles').updateOne({ key }, { $setOnInsert: { key, label } }, { upsert: true });
  }
};
