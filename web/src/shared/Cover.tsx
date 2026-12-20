export function Cover({ n }: { n: number }) {
  return (
    <img className="art" src={'/media/images/' + n + '/small'} loading="lazy" alt="" aria-hidden="true" />
  )
}
