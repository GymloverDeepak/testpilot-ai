// Health-check controller used by the frontend and for uptime monitoring.
export const getHealth = (req, res) => {
  res.status(200).json({
    success: true,
    message: 'TestPilot AI backend is running',
  });
};
