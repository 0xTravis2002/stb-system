import { useState } from "react";
import { HelpCircle, AlertTriangle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type PageGuideProps = {
  title: string;
  description: string;
  features?: string[];
  notes?: string[];
};

export default function PageGuide({
  title,
  description,
  features = [],
  notes = [],
}: PageGuideProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="fixed bottom-6 right-6 z-40 w-12 h-12 rounded-full bg-blue-600 text-white shadow-lg hover:bg-blue-700 flex items-center justify-center transition-colors"
        aria-label="Page guide"
        title="Page guide"
      >
        <HelpCircle className="w-6 h-6" />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-left">{title}</DialogTitle>
            <DialogDescription className="text-left pt-2">
              {description}
            </DialogDescription>
          </DialogHeader>

          {features.length > 0 && (
            <div className="pt-2">
              <h4 className="text-sm font-semibold text-gray-900 mb-2">
                Features
              </h4>
              <ul className="space-y-2">
                {features.map((f, i) => (
                  <li key={i} className="flex gap-2 text-sm text-gray-600">
                    <span className="text-blue-600 shrink-0">•</span>
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {notes.length > 0 && (
            <div className="pt-3">
              <h4 className="text-sm font-semibold text-amber-600 mb-2 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                Notes
              </h4>
              <ul className="space-y-2">
                {notes.map((n, i) => (
                  <li key={i} className="flex gap-2 text-sm text-gray-600">
                    <span className="text-amber-500 shrink-0">•</span>
                    <span>{n}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
