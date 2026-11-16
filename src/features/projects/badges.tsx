import { Badge } from '../../components/ui'
import type { BadgeTone } from '../../components/ui'
import { projectStatusLabels } from './model'
import type { ProjectStatus } from './model'

const statusTones: Record<ProjectStatus, BadgeTone> = {
  planned: 'gray',
  active: 'blue',
  completed: 'green',
}

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  return <Badge tone={statusTones[status]}>{projectStatusLabels[status]}</Badge>
}
