// Re-mounts on every navigation inside an organisation, so each screen fades in.
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-in">{children}</div>;
}
