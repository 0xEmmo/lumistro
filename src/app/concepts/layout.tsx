import ConceptSwitcher from "@/components/concepts/ConceptSwitcher";

export default function ConceptsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-concept-root="">
      {children}
      <ConceptSwitcher />
    </div>
  );
}
