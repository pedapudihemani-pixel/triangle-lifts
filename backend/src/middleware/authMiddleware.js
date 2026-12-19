import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export function signUserToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role || 'customer',
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn },
  );
}

export function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : '';

  if (!token) {
    return res.status(401).json({
      error: 'Authentication required. Please sign in.',
    });
  }

  try {
    const decoded = jwt.verify(token, env.jwtSecret);
    req.auth = {
      userId: decoded.sub,
      email: decoded.email,
      role: decoded.role || 'customer',
    };
    return next();
  } catch {
    return res.status(401).json({
      error: 'Invalid or expired authentication token.',
    });
  }
}

export function requireAdmin(req, res, next) {
  return requireAuth(req, res, () => {
    if (req.auth?.role !== 'admin') {
      return res.status(403).json({
        error: 'Administrator privileges required.',
      });
    }
    return next();
  });
}

export function optionalAuth(req, _res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : '';

  if (token) {
    try {
      const decoded = jwt.verify(token, env.jwtSecret);
      req.auth = { userId: decoded.sub, email: decoded.email };
    } catch {
      req.auth = null;
    }
  } else {
    req.auth = null;
  }
  return next();
}
