import React from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableHeader } from '@tiptap/extension-table-header';
import { TableCell } from '@tiptap/extension-table-cell';
import { Image } from '@tiptap/extension-image';
import { Box, HStack, Button, VStack } from '@chakra-ui/react';
import qrcode from 'qrcode-generator';
import './WysiwygEditor.css';

interface WysiwygEditorProps {
  value: string;
  onChange: (html: string) => void;
  onSave: () => void;
  onCancel: () => void;
}

export const WysiwygEditor: React.FC<WysiwygEditorProps> = ({
  value,
  onChange,
  onSave,
  onCancel,
}) => {
  const editorRef = React.useRef<HTMLDivElement>(null);
  const [resizingImage, setResizingImage] = React.useState<{
    element: HTMLImageElement;
    startX: number;
    startY: number;
    startWidth: number;
    startHeight: number;
  } | null>(null);

  const editor = useEditor({
    extensions: [
      StarterKit,
      Table.configure({
        resizable: true,
      }),
      TableRow,
      TableHeader,
      TableCell,
      Image.extend({
        addAttributes() {
          return {
            ...this.parent?.(),
            width: {
              default: null,
              parseHTML: element => element.style.width?.replace('px', ''),
              renderHTML: attributes => {
                if (!attributes.width) return {};
                return { style: `width: ${attributes.width}px; height: auto;` };
              },
            },
            height: {
              default: null,
              parseHTML: element => element.style.height?.replace('px', ''),
              renderHTML: attributes => {
                if (!attributes.height) return {};
                return { style: `height: ${attributes.height}px; width: auto;` };
              },
            },
          };
        },
      }).configure({
        allowBase64: true,
        HTMLAttributes: {
          class: 'resizable-image',
        },
      }),
    ],
    content: value,
    onUpdate: ({ editor }) => {
      onChange(editor.getHTML());
    },
  });

  const handleMouseDown = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.tagName === 'IMG') {
      const img = target as HTMLImageElement;
      setResizingImage({
        element: img,
        startX: e.clientX,
        startY: e.clientY,
        startWidth: img.offsetWidth,
        startHeight: img.offsetHeight,
      });
      e.preventDefault();
    }
  };

  React.useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!resizingImage) return;

      const deltaX = e.clientX - resizingImage.startX;
      const ratio = resizingImage.startWidth / resizingImage.startHeight;

      // Use deltaX for width change, maintain aspect ratio
      const newWidth = Math.max(50, resizingImage.startWidth + deltaX);
      const newHeight = newWidth / ratio;

      resizingImage.element.style.width = `${newWidth}px`;
      resizingImage.element.style.height = `${newHeight}px`;
    };

    const handleMouseUp = () => {
      if (resizingImage) {
        // Update editor content after resize
        if (editor) {
          onChange(editor.getHTML());
        }
      }
      setResizingImage(null);
    };

    if (resizingImage) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      return () => {
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
      };
    }
  }, [resizingImage, editor, onChange]);

  if (!editor) {
    return null;
  }

  const handleInsertQRCode = () => {
    const text = window.prompt('Voer tekst of URL in voor de QR-code:');
    if (!text || !text.trim()) return;

    const qr = qrcode(0, 'M');
    qr.addData(text.trim());
    qr.make();
    const src = qr.createDataURL(6, 4);

    editor.chain().focus().setImage({ src, alt: `QR-code: ${text.trim()}` }).run();
  };

  return (
    <VStack gap={3} align="stretch" h="100%">
      {/* Toolbar */}
      <HStack gap={1} bg="gray.100" p={2} borderRadius="md" wrap="wrap">
        <Button
          size="xs"
          variant={editor.isActive('bold') ? 'solid' : 'outline'}
          onClick={() => editor.chain().focus().toggleBold().run()}
          colorScheme="gray"
          title="Vet (Ctrl+B)"
        >
          <strong>B</strong>
        </Button>
        <Button
          size="xs"
          variant={editor.isActive('italic') ? 'solid' : 'outline'}
          onClick={() => editor.chain().focus().toggleItalic().run()}
          colorScheme="gray"
          title="Cursief (Ctrl+I)"
        >
          <em>I</em>
        </Button>
        <Button
          size="xs"
          variant={editor.isActive('strike') ? 'solid' : 'outline'}
          onClick={() => editor.chain().focus().toggleStrike().run()}
          colorScheme="gray"
          title="Doorgehaald"
        >
          <s>S</s>
        </Button>
        <Box borderLeft="1px solid" borderColor="gray.300" h="24px" />
        <Button
          size="xs"
          variant={editor.isActive('bulletList') ? 'solid' : 'outline'}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          colorScheme="gray"
          title="Ongenummerde lijst"
        >
          •
        </Button>
        <Button
          size="xs"
          variant={editor.isActive('orderedList') ? 'solid' : 'outline'}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          colorScheme="gray"
          title="Genummerde lijst"
        >
          1.
        </Button>
        <Box borderLeft="1px solid" borderColor="gray.300" h="24px" />
        <Button
          size="xs"
          variant="outline"
          onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
          colorScheme="gray"
          title="Tabel invoegen"
        >
          ⊞
        </Button>
        <Button
          size="xs"
          variant="outline"
          onClick={() => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'image/*';
            input.onchange = (e: Event) => {
              const file = (e.target as HTMLInputElement).files?.[0];
              if (file) {
                const reader = new FileReader();
                reader.onload = (event) => {
                  const src = event.target?.result as string;
                  editor.chain().focus().setImage({ src }).run();
                };
                reader.readAsDataURL(file);
              }
            };
            input.click();
          }}
          colorScheme="gray"
          title="Afbeelding invoegen"
        >
          🖼
        </Button>
        <Button
          size="xs"
          variant="outline"
          onClick={handleInsertQRCode}
          colorScheme="gray"
          title="QR-code invoegen"
        >
          QR
        </Button>
        <Box borderLeft="1px solid" borderColor="gray.300" h="24px" />
        <Button
          size="xs"
          variant="outline"
          onClick={() => editor.chain().focus().clearNodes().run()}
          colorScheme="gray"
          title="Opmaak wissen"
        >
          ⟲
        </Button>
      </HStack>

      {/* Editor */}
      <Box
        ref={editorRef}
        className="tiptap-editor-wrapper"
        flex={1}
        bg="white"
        borderWidth="1px"
        borderColor="gray.200"
        borderRadius="md"
        p={3}
        overflowY="auto"
        onMouseDown={handleMouseDown}
      >
        <EditorContent editor={editor} />
      </Box>

      {/* Action Buttons */}
      <HStack gap={2} w="100%">
        <Button colorScheme="blue" onClick={onSave} flex={1} size="sm">
          Opslaan
        </Button>
        <Button colorScheme="gray" variant="outline" onClick={onCancel} flex={1} size="sm">
          Annuleren
        </Button>
      </HStack>
    </VStack>
  );
};
