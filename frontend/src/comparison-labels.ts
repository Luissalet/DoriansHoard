export const deliveryLabels: Record<string, { heading: [string, string]; open: [string, string] }> = {
  review_style_pair: {
    heading: ["Juicio del propietario", "Owner's judgment"],
    open: ["Abrir juicio", "Open judgment"],
  },
  attach_style_comparison: {
    heading: ["Juicio recibido", "Received judgment"],
    open: ["Abrir juicio adjunto", "Open attached judgment"],
  },
  compare_style_pair: {
    heading: ["Comparación de estilo", "Style comparison"],
    open: ["Abrir juicio de estilo", "Open style judgment"],
  },
  evaluate_procedure_pair: {
    heading: ["Evaluación de procedimientos", "Procedure evaluation"],
    open: ["Abrir evaluación", "Open evaluation"],
  },
};
