// Read-only "SELECT" queries for the Secure Chat database, shown as tables.
// Run through query.bat, which sets `choice` (and `userA` / `userB`) first.

const cut = (s, n = 24) => (s == null ? '' : String(s).length > n ? String(s).slice(0, n) + '...' : String(s));
const when = (d) => (d ? d.toISOString().replace('T', ' ').slice(0, 19) : '');

// Messages joined with sender/receiver usernames (like a SQL JOIN on users)
function messageRows(match) {
  return db.messages.aggregate([
    { $match: match },
    { $lookup: { from: 'users', localField: 'sender', foreignField: '_id', as: 's' } },
    { $lookup: { from: 'users', localField: 'receiver', foreignField: '_id', as: 'r' } },
    { $sort: { createdAt: 1 } },
  ]).toArray().map((m) => ({
    sender: m.s[0] ? m.s[0].username : '(deleted)',
    receiver: m.r[0] ? m.r[0].username : '(deleted)',
    type: m.type,
    'content (encrypted)': cut(m.content, 30),
    iv: cut(m.iv, 16),
    signature: cut(m.signature, 20),
    expiresAt: when(m.expiresAt),
    createdAt: when(m.createdAt),
  }));
}

function show(title, rows) {
  print('\n  ' + title + '  (' + rows.length + ' rows)\n');
  if (rows.length) console.table(rows);
  else print('  No rows found.');
}

switch (choice) {
  case 1: // SELECT * FROM users
    show('USERS', db.users.find().sort({ createdAt: 1 }).toArray().map((u) => ({
      username: u.username,
      email: u.email,
      'password (bcrypt hash)': cut(u.password, 22),
      publicKey: cut(u.publicKey, 26),
      twoFactorEnabled: u.twoFactorEnabled ? 'yes' : 'no',
      twoFactorSecret: u.twoFactorSecret ? '(set)' : '',
      createdAt: when(u.createdAt),
    })));
    break;

  case 2: // SELECT ... FROM messages JOIN users
    show('MESSAGES', messageRows({}));
    break;

  case 3: { // messages between two users
    const ids = db.users.find({ username: { $in: [userA, userB] } }).toArray();
    const a = ids.find((u) => u.username === userA);
    const b = ids.find((u) => u.username === userB);
    if (!a || !b) { print('\n  User not found: ' + (!a ? userA : userB)); break; }
    show('MESSAGES BETWEEN ' + userA + ' AND ' + userB, messageRows({
      $or: [{ sender: a._id, receiver: b._id }, { sender: b._id, receiver: a._id }],
    }));
    break;
  }

  case 4: // SELECT sender, type, COUNT(*) ... GROUP BY sender, type
    show('MESSAGE COUNT PER USER AND TYPE', db.messages.aggregate([
      { $group: { _id: { sender: '$sender', type: '$type' }, count: { $sum: 1 } } },
      { $lookup: { from: 'users', localField: '_id.sender', foreignField: '_id', as: 's' } },
      { $sort: { count: -1 } },
    ]).toArray().map((g) => ({
      sender: g.s[0] ? g.s[0].username : '(deleted)',
      type: g._id.type,
      messages: g.count,
    })));
    break;

  case 5: // SELECT COUNT(*) per table
    show('TABLE SIZES', ['users', 'messages'].map((c) => ({ collection: c, rows: db[c].countDocuments() })));
    break;

  case 6: { // Images and voice notes: stored inline in messages.content as encrypted base64
    const kb = (n) => Math.round(n / 1024 * 10) / 10;
    show('IMAGE / AUDIO MESSAGES', db.messages.aggregate([
      { $match: { type: { $in: ['image', 'audio'] } } },
      { $lookup: { from: 'users', localField: 'sender', foreignField: '_id', as: 's' } },
      { $lookup: { from: 'users', localField: 'receiver', foreignField: '_id', as: 'r' } },
      { $addFields: { bytes: { $strLenBytes: '$content' } } },
      { $sort: { createdAt: 1 } },
    ]).toArray().map((m) => ({
      sender: m.s[0] ? m.s[0].username : '(deleted)',
      receiver: m.r[0] ? m.r[0].username : '(deleted)',
      type: m.type,
      'stored KB': kb(m.bytes),
      'approx raw KB': kb(m.bytes / 1.8), // data URL base64 + AES base64 ~ 1.8x
      'content start': cut(m.content, 20),
      createdAt: when(m.createdAt),
    })));
    show('TOTAL SIZE PER TYPE', db.messages.aggregate([
      { $group: { _id: '$type', count: { $sum: 1 }, bytes: { $sum: { $strLenBytes: '$content' } } } },
      { $sort: { _id: 1 } },
    ]).toArray().map((g) => ({ type: g._id, messages: g.count, 'stored KB': kb(g.bytes) })));
    break;
  }
}
