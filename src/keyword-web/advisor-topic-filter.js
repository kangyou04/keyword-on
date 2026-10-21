export function filterAdvisorTopics(rows,topics){const selected=new Set(topics);return selected.size?rows.filter(row=>selected.has(row.topic)):rows;}
