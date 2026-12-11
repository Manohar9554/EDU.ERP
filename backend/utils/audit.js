/**
 * Records an immutable audit trail entry for create/update/delete or auth actions.
 */
async function recordAudit(
  dbClient,
  { actorUserId = null, actorRole = null, action, entityType, entityId = null, details = {}, ipAddress = null }
) {
  await dbClient.query(
    `INSERT INTO audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, details, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
    [
      actorUserId,
      actorRole,
      action,
      entityType,
      entityId !== null && entityId !== undefined ? String(entityId) : null,
      JSON.stringify(details || {}),
      ipAddress,
    ]
  );
}

module.exports = { recordAudit };
