// Claude's own Share, Comment and "who is here" controls, drawn inside Story Desk's top bar on the Claude page.
import 'react'
declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'claude-share': React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement>
      'claude-comment': React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement>
      'claude-people': React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement>
    }
  }
}
