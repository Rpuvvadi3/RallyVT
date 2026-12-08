// Blocking (user_blocks in 010_security.sql). A block is one person's choice, but its effects are:
//   - DMs and friend requests: refused in BOTH directions (neither person can reach the other)
//   - event and group chats: the blocker no longer sees the blocked person's messages, live or in history.
//     The blocked person still sees the blocker's messages, and both stay members.
const db = require('../db');

const BLOCKED = { error: "You can't message this person.", code: 'blocked' };

async function isBlockedEitherWay(a, b, client = db) {
  const { rows } = await client.query(
    `SELECT EXISTS (SELECT 1 FROM user_blocks
                    WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)) AS blocked`,
    [a, b]
  );
  return rows[0].blocked;
}

// SQL condition hiding messages (alias m) whose sender the viewer blocked. viewerParam is the viewer's $n.
function hideBlockedSendersSql(viewerParam, alias = 'm') {
  return `NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE ub.blocker_id = ${viewerParam} AND ub.blocked_id = ${alias}.sender_id)`;
}

// The recipients who should get a live message from senderId: everyone except people who blocked the sender
async function withoutBlockersOf(userIds, senderId, client = db) {
  if (!senderId || userIds.length === 0) return userIds;
  const { rows } = await client.query(
    `SELECT blocker_id FROM user_blocks WHERE blocked_id = $1 AND blocker_id = ANY($2::uuid[])`,
    [senderId, userIds]
  );
  const blockers = new Set(rows.map((r) => r.blocker_id));
  return userIds.filter((id) => !blockers.has(id));
}

module.exports = { BLOCKED, isBlockedEitherWay, hideBlockedSendersSql, withoutBlockersOf };
