export const formats={
  docx:['Word','Rebuilds selectable text with spacing, font styling and simple tables. Isolated figures can carry over as pictures. Complex pages that cannot be rebuilt safely are kept as full-page pictures (not editable). For exact visuals, choose Keep page appearance.'],
  xlsx:['Excel','Infers rows and columns from selectable text. One sheet per page; all values are text so IDs keep leading zeros. Review the result before calculating.'],
  pptx:['PowerPoint','Preserves the appearance as one page image per slide. Individual words and shapes are not editable.'],
  txt:['plain text','Extracts selectable text in approximate reading order. Columns and tables may need cleanup.'],
  jpg:['JPG','Saves one JPG per page, bundled into a ZIP for multiple pages. Up to 144 dpi, with a 2400-pixel long edge.'],
  png:['PNG','Saves one PNG per page, bundled into a ZIP for multiple pages. Up to 144 dpi, with a 2400-pixel long edge.']
}
