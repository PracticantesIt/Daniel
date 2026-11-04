import mysql from 'mysql2/promise';
import { readFileSync } from 'node:fs';

export function createDatabase(config) {
  const pool = mysql.createPool({
    host: config.host, port: config.port, user: config.user,
    password: config.password, database: config.database,
    waitForConnections: true, connectionLimit: 5, queueLimit: 30,
    connectTimeout: 10000, timezone: 'Z', charset: 'utf8mb4',
    supportBigNumbers: true, bigNumberStrings: true, multipleStatements: false,
    ...(config.ssl ? { ssl: { rejectUnauthorized: true, ...(config.ca ? { ca: readFileSync(config.ca) } : {}) } } : {}),
  });
  async function withConnection(fn, transaction = false) {
    const connection = await pool.getConnection();
    try {
      await connection.query("SET SESSION time_zone = '+00:00'");
      await connection.query("SET SESSION sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION'");
      if (transaction) await connection.beginTransaction();
      const result = await fn(connection);
      if (transaction) await connection.commit();
      return result;
    } catch (error) {
      if (transaction) await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }
  return { withConnection, transaction: fn => withConnection(fn, true), close: () => pool.end() };
}
