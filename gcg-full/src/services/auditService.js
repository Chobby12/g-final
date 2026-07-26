const Audit = require('../models/Audit');
const logger = require('../utils/logger');

const log = async ({ actor, actorRole, actorIp, action, resourceType, resourceId, description, meta, success = true, errorMessage }) => {
  try {
    await Audit.create({ actor, actorRole, actorIp, action, resourceType, resourceId, description, meta, success, errorMessage });
  } catch (err) {
    // Audit failures should never crash the app
    logger.error('Audit log failed:', err.message);
  }
};

// Convenience wrappers
const logAuth    = (data) => log({ ...data, resourceType: 'user' });
const logWill    = (data) => log({ ...data, resourceType: 'will' });
const logDoc     = (data) => log({ ...data, resourceType: 'document' });
const logInvoice = (data) => log({ ...data, resourceType: 'invoice' });

module.exports = { log, logAuth, logWill, logDoc, logInvoice };
