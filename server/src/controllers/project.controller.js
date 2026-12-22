// HTTP handlers for /api/projects. Express 5 forwards thrown/rejected errors
// to the centralized error handler, so no try/catch is needed here.
import * as projectService from '../services/project.service.js';

export async function createProject(req, res) {
  const project = await projectService.createProject(req.validated.body);
  res.status(201).json({ success: true, message: 'Project created successfully', data: project });
}

export function listProjects(req, res) {
  const projects = projectService.listProjects();
  res.json({ success: true, message: 'Projects retrieved successfully', data: projects });
}

export function getProject(req, res) {
  const project = projectService.getProject(req.validated.params.id);
  res.json({ success: true, message: 'Project retrieved successfully', data: project });
}

export async function deleteProject(req, res) {
  const result = await projectService.deleteProject(req.validated.params.id);
  res.json({ success: true, message: 'Project deleted successfully', data: result });
}

// "With Authentication" settings of a project. Responses never contain the password
// or the full username.
export function getAuthentication(req, res) {
  const data = projectService.getAuthentication(req.validated.params.id);
  res.json({ success: true, message: 'Authentication settings retrieved', data });
}

export function updateAuthentication(req, res) {
  const data = projectService.updateAuthentication(req.validated.params.id, req.validated.body);
  res.json({ success: true, message: data.enabled ? 'Authentication settings saved' : 'Authentication disabled', data });
}

export function deleteAuthentication(req, res) {
  const data = projectService.deleteAuthentication(req.validated.params.id);
  res.json({ success: true, message: 'Authentication disabled; saved credentials were deleted', data });
}
