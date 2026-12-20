import { useEditorialPost } from './useEditorialPost'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Crop as CropIcon, Upload } from 'lucide-react'
import { cropArea, fileSize, imageError, kinds, original, type Asset, type Kind } from './media'

type Source = { file: File; bitmap: ImageBitmap }
type Props = { kind?: Kind; locked?: boolean; uploaded: (asset: Asset) => void; cancel: () => void }

function draw(
  canvas: HTMLCanvasElement,
  image: ImageBitmap,
  area: ReturnType<typeof cropArea>,
  scale: number,
) {
  canvas.width = Math.max(1, Math.round(area.w * scale))
  canvas.height = Math.max(1, Math.round(area.h * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Браузер не смог открыть изображение.')
  context.drawImage(image, area.x, area.y, area.w, area.h, 0, 0, canvas.width, canvas.height)
}

async function cropFile({ bitmap, file }: Source, area: ReturnType<typeof cropArea>) {
  if (area.w === bitmap.width && area.h === bitmap.height) return file
  const canvas = document.createElement('canvas')
  draw(canvas, bitmap, area, 1)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.94))
  if (!blob) throw new Error('Не удалось обрезать изображение.')
  return new File(
    [blob],
    file.name.replace(/\.[^.]*$/, '') + (blob.type === 'image/webp' ? '.webp' : '.png'),
    { type: blob.type },
  )
}

export function AssetUpload({ kind = 'illustration', locked, uploaded, cancel }: Props) {
  const post = useEditorialPost()
  const [file, setFile] = useState<File>()
  const [image, setImage] = useState<Source>()
  const [name, setName] = useState('')
  const [crop, setCrop] = useState(original)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  function select(files: FileList | null) {
    if (!files?.length) return
    const next = files[0]
    const problem = files.length > 1 ? 'Загружайте по одному изображению.' : imageError(next)
    setFile(problem ? undefined : next)
    setName(problem ? '' : next.name.replace(/\.[^.]+$/, '').slice(0, 160))
    setImage(undefined)
    setCrop(original)
    setError(problem ?? '')
  }
  useEffect(() => {
    if (!file) return
    let disposed = false
    let opened: ImageBitmap | undefined
    void createImageBitmap(file)
      .then((bitmap) => {
        if (disposed) return bitmap.close()
        opened = bitmap
        if (Math.max(bitmap.width, bitmap.height) > 8192 || bitmap.width * bitmap.height > 24000000) {
          setError('Изображение больше 24 Мп или одна из сторон длиннее 8192 пикселей.')
          bitmap.close()
          return
        }
        setImage({ file, bitmap })
      })
      .catch(() => {
        if (!disposed) setError('Не удалось прочитать изображение. Проверьте формат и содержимое файла.')
      })
    return () => {
      disposed = true
      opened?.close()
    }
  }, [file])

  useEffect(() => {
    if (!image || !canvas.current) return
    const { width, height } = image.bitmap
    const area = cropArea(width, height, crop)
    draw(canvas.current, image.bitmap, area, Math.min(1, 960 / Math.max(area.w, area.h)))
  }, [image, crop])
  const area = image && cropArea(image.bitmap.width, image.bitmap.height, crop)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!image || !area || busy) return
    const body = new FormData(e.currentTarget)
    body.set('name', name.trim())
    if (locked) body.set('kind', kind)
    setBusy(true)
    setError('')
    try {
      const converted = await cropFile(image, area)
      const problem = imageError(converted)
      if (problem) throw new Error(problem)
      body.set('file', converted)
      uploaded(await post<Asset>('/assets', body))
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <form className="ed-panel" onSubmit={submit}>
      <h2>Загрузка изображения</h2>
      <fieldset disabled={busy} className="ed-stack">
        <label
          className="ed-drop"
          data-dragging={dragging}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            if (!busy) select(e.dataTransfer.files)
          }}
        >
          <Upload aria-hidden />
          <strong>
            {file
              ? file.name + ' · ' + fileSize(file.size)
              : 'Перетащите файл сюда или выберите на устройстве'}
          </strong>
          <span className="muted">JPEG, PNG или WebP до 12 МиБ, до 24 Мп</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Файл изображения"
            onChange={(e) => {
              select(e.target.files)
              e.target.value = ''
            }}
          />
        </label>
        {image && area && (
          <div className="ed-crop">
            <canvas ref={canvas} aria-label="Предпросмотр изображения" />
            <div className="ed-stack">
              <strong>
                <CropIcon size={16} aria-hidden /> Кадрирование · {area.w} × {area.h}
              </strong>
              <label>
                Пропорции
                <select
                  className="field"
                  value={crop.ratio}
                  onChange={(e) => setCrop({ ...crop, ratio: Number(e.target.value) })}
                >
                  <option value="0">Исходные</option>
                  <option value={1}>Квадрат · 1:1</option>
                  <option value={3 / 2}>Обложка · 3:2</option>
                  <option value={3 / 4}>Портрет · 3:4</option>
                  <option value={16 / 9}>Широкий · 16:9</option>
                  <option value={3}>Баннер · 3:1</option>
                </select>
              </label>
              <label>
                Масштаб
                <input
                  type="range"
                  min="1"
                  max="4"
                  step="0.05"
                  value={crop.zoom}
                  onChange={(e) => setCrop({ ...crop, zoom: Number(e.target.value) })}
                />
              </label>
              <label>
                По горизонтали
                <input
                  type="range"
                  disabled={area.w === image.bitmap.width}
                  value={crop.x}
                  onChange={(e) => setCrop({ ...crop, x: Number(e.target.value) })}
                />
              </label>
              <label>
                По вертикали
                <input
                  type="range"
                  disabled={area.h === image.bitmap.height}
                  value={crop.y}
                  onChange={(e) => setCrop({ ...crop, y: Number(e.target.value) })}
                />
              </label>
              <button type="button" className="link" onClick={() => setCrop(original)}>
                Сбросить обрезку
              </button>
            </div>
          </div>
        )}
        <div className="ed-fields">
          <label>
            Название изображения
            <input
              className="field"
              required
              maxLength={160}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Тип изображения
            <select className="field" name="kind" disabled={locked} defaultValue={kind}>
              {Object.entries(kinds).map(([v, title]) => (
                <option key={v} value={v}>
                  {title}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Альтернативный текст
          <textarea
            className="field"
            name="alt"
            maxLength={500}
            rows={2}
            placeholder="Что изображено на картинке?"
          />
        </label>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="ed-row">
          <button type="submit" className="primary" disabled={!image || !name.trim()}>
            {busy ? 'Отправляем…' : 'Загрузить'}
          </button>
          <button type="button" className="secondary" onClick={cancel}>
            Отмена
          </button>
        </div>
      </fieldset>
    </form>
  )
}
