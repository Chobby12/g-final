const logger = require('../utils/logger');

let twilioClient;

const getClient = () => {
  if (twilioClient) return twilioClient;
  try {
    const twilio = require('twilio');
    twilioClient = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
    return twilioClient;
  } catch (err) {
    logger.error('Twilio init failed:', err.message);
    return null;
  }
};

const sendSMS = async (to, body) => {
  if (process.env.NODE_ENV === 'development') {
    logger.info(`[DEV SMS] To: ${to} | Body: ${body}`);
    return { sid: 'dev-mode-no-send' };
  }

  const client = getClient();
  if (!client) throw new Error('SMS service unavailable');

  try {
    const msg = await client.messages.create({
      body,
      from: process.env.TWILIO_PHONE_NUMBER,
      to,
    });
    logger.info(`SMS sent to ${to}: ${msg.sid}`);
    return msg;
  } catch (err) {
    logger.error(`SMS failed to ${to}:`, err.message);
    throw err;
  }
};

const sendOTPSMS = (phone, otp) =>
  sendSMS(phone, `Your Green Courage verification code is: ${otp}. Valid for 10 minutes. Do not share this code.`);

module.exports = { sendSMS, sendOTPSMS };
