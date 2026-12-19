// HTTP handlers for /api/projects. Express 5 forwards thrown/rejected errors
// to the centralized error handler, so no try/catch is needed here.
import * as projectService from '../services/project.service.js';

export async function createProject(req, res) {
  const project = await projectService.createProject(req.validated.body);
  res.status(201).json({ success: true, message: 'Project created successfully', data: project });
}

export async function listProjects(req, res) {
  const projects = await projectService.listProjects();
  res.json({ success: true, message: 'Projects retrieved successfully', data: projects });
}

export async function getProject(req, res) {
  const project = await projectService.getProject(req.validated.params.id);
  res.json({ success: true, message: 'Project retrieved successfully', data: project });
}

export async function deleteProject(req, res) {
  const result = await projectService.deleteProject(req.validated.params.id);
  res.json({ success: true, message: 'Project deleted successfully', data: result });
}
