export const notFoundHandler = (req, res) => {
  res.status(404).json({
    error: `Route not found: ${req.method} ${req.originalUrl}`,
  });
};

// Express recognizes error-handling middleware by its 4 parameters: (err, req, res, next)
export const errorHandler = (err, req, res, next) => {
  // Malformed JSON sent in request body
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Invalid JSON payload' });
  }

  // MongoDB duplicate key (e.g., trying to monitor the exact same URL twice)
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return res.status(409).json({
      error: `A record with this ${field} already exists`,
    });
  }

  // Mongoose invalid ObjectId / cast error
  if (err.name === 'CastError') {
    return res.status(400).json({
      error: `Invalid value for '${err.path}'`,
    });
  }

  // Mongoose schema validation error
  if (err.name === 'ValidationError') {
    return res.status(400).json({
      error: 'Database validation failed',
      details: Object.values(err.errors).map((e) => ({
        field: e.path,
        message: e.message,
      })),
    });
  }

  const statusCode = err.statusCode || err.status || 500;
  console.error(`[Error ${statusCode}] ${err.message}`);

  res.status(statusCode).json({
    error: statusCode === 500 ? 'Internal server error' : err.message,
  });
};