const NodeEnvironment = require('jest-environment-node').default;

/**
 * Exposes host Uint8Array and ArrayBuffer to Jest's VM realm so BSON/MongoDB driver
 * binary serialization works identically to standard Node.js runtime.
 */
class MongoNodeEnvironment extends NodeEnvironment {
  async setup() {
    await super.setup();
    this.global.Uint8Array = Uint8Array;
    this.global.ArrayBuffer = ArrayBuffer;
  }
}

module.exports = MongoNodeEnvironment;
