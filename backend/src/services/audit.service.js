const { AuditLog } = require('../models/AuditLog');

async function recordAuditLog({
  actorRole,
  actorId = null,
  action,
  resourceType,
  resourceId,
  beforeState = null,
  afterState = null,
  req = null,
  reason = '',
  session = null
}) {
  const doc = {
    actorRole,
    actorId,
    action,
    resourceType,
    resourceId: String(resourceId),
    beforeState,
    afterState,
    metadata: {
      ipAddress: req?.ip ? String(req.ip).slice(0, 64) : '',
      userAgent: req?.get ? String(req.get('user-agent') || '').slice(0, 256) : '',
      reason: String(reason || '').slice(0, 500)
    }
  };

  await AuditLog.create([doc], session ? { session } : {});
}

module.exports = { recordAuditLog };
