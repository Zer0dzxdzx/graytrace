import { Pagination } from 'antd';
import { ArrowIcon } from '../../components/Marks';

interface PagesProps {
  current: number;
  total: number;
  pageSize: number;
  onChange: (page: number) => void;
}

/** 表格下面的页码，只有一页时不出现。 */
function Pages(props: PagesProps) {
  return (
    <Pagination
      {...props}
      className="review-pages"
      hideOnSinglePage
      showSizeChanger={false}
      itemRender={(_page, type, original) => {
        if (type !== 'prev' && type !== 'next') return original;
        return (
          <button type="button" className="ant-pagination-item-link" aria-label={type === 'prev' ? '上一页' : '下一页'}>
            <ArrowIcon back={type === 'prev'} size={16} />
          </button>
        );
      }}
    />
  );
}

export default Pages;
