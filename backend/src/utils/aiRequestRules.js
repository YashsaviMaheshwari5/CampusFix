import { AppError } from './AppError.js';

function objectBody(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError('Provide a valid JSON object.', 400, 'VALIDATION_ERROR');
  if (Object.keys(body).some((key) => !allowed.includes(key))) throw new AppError('Request contains unsupported fields.', 400, 'VALIDATION_ERROR');
}
function text(value, name, min, max) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) throw new AppError(`${name} must be ${min}–${max} characters.`, 400, 'VALIDATION_ERROR');
  return value.trim();
}

export function validateKnowledgeQuestion(body) {
  objectBody(body, ['question']);
  return { question: text(body.question, 'Question', 5, 1000) };
}
export function validateInsightsRequest(body) {
  objectBody(body, ['from', 'to', 'bucket', 'departmentId', 'category', 'status', 'priority', 'compare']);
  const query = {};
  for (const [key, value] of Object.entries(body)) {
    if (typeof value !== 'string') throw new AppError(`Choose a valid ${key} filter.`, 400, 'VALIDATION_ERROR');
    query[key] = value;
  }
  return query;
}

export function validateKnowledgeAnswer(output, sources) {
  const sourceIds = new Set(sources.map((source) => source.id));
  if (typeof output?.answer !== 'string' || output.answer.trim().length < 1 || output.answer.length > 4000 ||
    !Array.isArray(output?.sourceIds) || output.sourceIds.some((id) => !sourceIds.has(id))) {
    throw new AppError('The AI provider returned an invalid answer. Try the article search instead.', 502, 'AI_INVALID_OUTPUT');
  }
  return { answer: output.answer.trim(), sources: sources.filter((source) => output.sourceIds.includes(source.id)) };
}

export function validateInsightsOutput(output, range) {
  if (!Array.isArray(output?.insights) || output.insights.length > 8) {
    throw new AppError('The AI provider returned invalid insights. Please retry later.', 502, 'AI_INVALID_OUTPUT');
  }
  const invalidItem = output.insights.some((item) => {
    const invalidShape = !['theme', 'pattern', 'operational-suggestion', 'comparison'].includes(item?.type) ||
      typeof item?.title !== 'string' || item.title.trim().length < 1 || item.title.length > 120 ||
      typeof item?.description !== 'string' || item.description.trim().length < 1 || item.description.length > 600 ||
      typeof item?.dataBasis !== 'string' || item.dataBasis.trim().length < 1 || item.dataBasis.length > 300;
    if (invalidShape) return true;
    return Boolean(range && (!item.dataBasis.includes(range.from) || !item.dataBasis.includes(range.to) || !/\d/.test(item.dataBasis)));
  });
  if (invalidItem) {
    throw new AppError('The AI provider returned invalid insights. Please retry later.', 502, 'AI_INVALID_OUTPUT');
  }
  return output.insights.map(({ type, title, description, dataBasis }) => ({ type, title: title.trim(), description: description.trim(), dataBasis: dataBasis.trim() }));
}`n