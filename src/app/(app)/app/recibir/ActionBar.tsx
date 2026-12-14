// A step's actions at the thumb on a phone or tablet, fixed over the hidden tab bar; on a computer, at the card's foot, the last one on the right.
export function ActionBar({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-action-bar
      className="fixed inset-x-0 bottom-0 z-sticky border-t-2 border-border-strong bg-surface-paper px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:static lg:border-t-2 lg:border-border-subtle lg:bg-transparent lg:px-0 lg:pt-5 lg:pb-0"
    >
      <div className="mx-auto flex max-w-xl gap-2 lg:mx-0 lg:max-w-none lg:*:last:ml-auto">
        {children}
      </div>
    </div>
  );
}
