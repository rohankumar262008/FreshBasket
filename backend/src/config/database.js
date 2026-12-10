const mongoose = require('mongoose');
const { logger } = require('./logger');

const READY_STATE_LABELS = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting'
};

let replicaSetInfo = {
  checked: false,
  isReplicaSet: false,
  setName: null
};

/**
 * Queries MongoDB hello command to verify replica-set membership for ACID transactions.
 */
async function inspectReplicaSetStatus() {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    replicaSetInfo = { checked: false, isReplicaSet: false, setName: null };
    return replicaSetInfo;
  }

  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  const setName = hello.setName || null;
  const isReplicaSet = Boolean(setName && (hello.isWritablePrimary || hello.ismaster));

  replicaSetInfo = {
    checked: true,
    isReplicaSet,
    setName
  };
  return replicaSetInfo;
}

/**
 * Connects to MongoDB and enforces replica-set transaction support when required.
 */
async function connectDatabase(uri, { requireReplicaSet = true } = {}) {
  if (!uri) {
    throw new Error('MongoDB connection URI is missing');
  }

  mongoose.set('strictQuery', true);

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
    maxPoolSize: 20,
    runtimeAdapters: { os: require('os') }
  });

  const rs = await inspectReplicaSetStatus();
  if (requireReplicaSet && !rs.isReplicaSet) {
    await mongoose.disconnect();
    replicaSetInfo = { checked: false, isReplicaSet: false, setName: null };
    throw new Error(
      'MongoDB Replica Set is required for ACID transactions, but the connected instance is not a writable replica-set primary.'
    );
  }

  logger.info('Connected to MongoDB', {
    replicaSet: rs.isReplicaSet,
    setName: rs.setName
  });

  return mongoose.connection;
}

/**
 * Executes a callback inside a MongoDB replica-set ACID transaction.
 */
async function runInTransaction(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

/**
 * Returns live database and replica-set health metadata without throwing.
 */
async function getDatabaseHealth() {
  const readyState = mongoose.connection.readyState;
  const stateLabel = READY_STATE_LABELS[readyState] || 'unknown';

  if (readyState !== 1 || !mongoose.connection.db) {
    return {
      connected: false,
      readyState,
      status: stateLabel,
      replicaSet: false,
      replicaSetName: null,
      transactionsSupported: false
    };
  }

  try {
    await mongoose.connection.db.admin().ping();
    const rs = await inspectReplicaSetStatus();
    return {
      connected: true,
      readyState,
      status: stateLabel,
      replicaSet: rs.isReplicaSet,
      replicaSetName: rs.setName,
      transactionsSupported: rs.isReplicaSet
    };
  } catch {
    return {
      connected: false,
      readyState,
      status: 'error',
      replicaSet: false,
      replicaSetName: null,
      transactionsSupported: false
    };
  }
}

async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  replicaSetInfo = { checked: false, isReplicaSet: false, setName: null };
}

module.exports = {
  connectDatabase,
  disconnectDatabase,
  getDatabaseHealth,
  inspectReplicaSetStatus,
  runInTransaction
};
